import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getActionAdmin, getCurrentProfile } from "@/lib/auth";
import { matchesJpegFrame } from "@/lib/image/jpeg-frame";
import {
  RESULT_IMAGE_BUCKET,
  RESULT_IMAGE_HEIGHT,
  RESULT_IMAGE_MAX_BYTES,
  RESULT_IMAGE_WIDTH,
  resultImageHref,
} from "@/lib/result-image";
import { hasSameOrigin } from "@/lib/security/request-origin";
import { createRequiredServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const resultId = z.string().uuid();
const revisionNumber = z.coerce.number().int().positive().max(2147483646);
const imageHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: imageHeaders });
}

export async function GET(_request: Request, { params }: RouteContext) {
  const parsed = resultId.safeParse((await params).id);
  if (!parsed.success) return jsonError("赛事图片不存在。", 404);

  const db = createRequiredServiceClient();
  const { data: result, error } = await db.from("results").select("image_path,status")
    .eq("id", parsed.data).maybeSingle();
  if (error) {
    console.error("[result-image] lookup failed", error.message);
    return jsonError("读取赛事图片失败。", 500);
  }
  if (!result?.image_path || (result.status !== "published" && (await getCurrentProfile())?.role !== "admin")) {
    return jsonError("赛事图片不存在。", 404);
  }

  const { data: image, error: downloadError } = await db.storage
    .from(RESULT_IMAGE_BUCKET).download(result.image_path);
  if (downloadError || !image) {
    console.error("[result-image] download failed", downloadError?.message);
    return jsonError("读取赛事图片失败。", 500);
  }
  return new Response(image, { headers: { ...imageHeaders, "Content-Type": "image/jpeg" } });
}

async function updateImage(request: Request, { params }: RouteContext) {
  if (!hasSameOrigin(request)) return jsonError("请求来源无效。", 403);
  const admin = await getActionAdmin();
  if (!admin.ok) return jsonError(admin.error, 403);

  const parsed = resultId.safeParse((await params).id);
  if (!parsed.success) return jsonError("榜单不存在。", 404);
  const id = parsed.data;
  // The form only contains a cropped JPEG and a revision.
  if (Number(request.headers.get("content-length")) > RESULT_IMAGE_MAX_BYTES + 4096) {
    return jsonError(`裁剪后的图片不能超过 ${RESULT_IMAGE_MAX_BYTES / (1024 * 1024)} MB。`, 413);
  }
  const form = await request.formData().catch(() => null);
  const revision = revisionNumber.safeParse(form?.get("revision"));
  if (!revision.success) return jsonError("榜单版本无效，请刷新后重试。", 400);
  const expectedRevision = revision.data;
  const file = form?.get("file");
  const removing = request.method === "DELETE";

  const db = createRequiredServiceClient();
  const { data: current, error: lookupError } = await db.from("results").select("image_path,revision")
    .eq("id", id).maybeSingle();
  if (lookupError) {
    console.error("[result-image] lookup failed", lookupError.message);
    return jsonError("读取榜单失败，请稍后重试。", 500);
  }
  if (!current) return jsonError("榜单不存在。", 404);
  if (current.revision !== expectedRevision) return jsonError("榜单已被更新，请刷新后重试。", 409);
  if (removing && !current.image_path) return NextResponse.json({ ok: true });

  const storage = db.storage.from(RESULT_IMAGE_BUCKET);
  async function removeFile(path: string) {
    const { error } = await storage.remove([path]);
    if (error) console.error("[result-image] storage cleanup failed", error.message);
  }

  let newPath: string | null = null;
  if (!removing) {
    if (file instanceof File && file.size > RESULT_IMAGE_MAX_BYTES) {
      return jsonError(`裁剪后的图片不能超过 ${RESULT_IMAGE_MAX_BYTES / (1024 * 1024)} MB。`, 413);
    }
    if (!(file instanceof File) || file.type !== "image/jpeg" ||
        !matchesJpegFrame(new Uint8Array(await file.arrayBuffer()), RESULT_IMAGE_WIDTH, RESULT_IMAGE_HEIGHT)) {
      return jsonError(`请上传裁剪为 ${RESULT_IMAGE_WIDTH} × ${RESULT_IMAGE_HEIGHT} 的 JPEG 赛事图片。`, 400);
    }
    newPath = id + "/" + crypto.randomUUID() + ".jpg";
    const { error } = await storage.upload(newPath, file, { contentType: "image/jpeg", upsert: false });
    if (error) {
      await removeFile(newPath);
      console.error("[result-image] upload failed", error.message);
      return jsonError("图片上传失败，请稍后重试。", 500);
    }
  }

  const nextRevision = expectedRevision + 1;
  const { data: saved, error: saveError } = await db.from("results")
    .update({ image_path: newPath, revision: nextRevision }).eq("id", id).eq("revision", expectedRevision)
    .select("revision").maybeSingle();
  if (saveError) {
    // A lost response can occur after the update commits. Only remove a file once
    // the current reference is known, so a retry cannot break the saved image.
    const { data: latest, error: readError } = await db.from("results").select("image_path,revision")
      .eq("id", id).maybeSingle();
    if (readError || latest?.image_path !== newPath || (latest?.revision ?? 0) < nextRevision) {
      if (newPath && !readError) await removeFile(newPath);
      console.error("[result-image] save failed", saveError.message);
      return jsonError("保存赛事图片失败，请刷新后重试。", 500);
    }
  } else if (!saved) {
    if (newPath) await removeFile(newPath);
    return jsonError("榜单已被更新，请刷新后重试。", 409);
  }

  if (current.image_path) await removeFile(current.image_path);
  revalidatePath("/admin/results/" + id);
  revalidatePath("/hall-of-fame");
  revalidatePath("/admin/hall-of-fame");
  revalidatePath("/history");
  revalidatePath("/admin/history");
  revalidatePath("/characters/[id]", "page");
  revalidatePath("/results/" + id);
  return NextResponse.json({ ok: true, url: newPath ? resultImageHref(id, nextRevision) : null });
}

export async function POST(request: Request, context: RouteContext) {
  return updateImage(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return updateImage(request, context);
}
