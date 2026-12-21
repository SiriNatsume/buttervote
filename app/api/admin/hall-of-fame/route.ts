import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getActionAdmin } from "@/lib/auth";
import {
  HALL_OF_FAME_BUCKET,
  HALL_OF_FAME_IMAGE_TYPES,
  HALL_OF_FAME_MAX_FILE_SIZE,
  HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE,
  HALL_OF_FAME_THUMBNAIL_TYPES,
  hallOfFameIssues,
} from "@/lib/hall-of-fame";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { loadJourneyOpponentNames } from "@/lib/hall-of-fame-opponents";
import {
  getValidationMessage,
  hallOfFameEntryInputSchema,
} from "@/lib/validation/hall-of-fame";

export const runtime = "nodejs";

const allowedTypes = new Set<string>(HALL_OF_FAME_IMAGE_TYPES);
const allowedThumbnailTypes = new Set<string>(HALL_OF_FAME_THUMBNAIL_TYPES);
const extensionByType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function getFormText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function logServerError(scope: string, error: { message: string }) {
  console.error(`[hall-of-fame] ${scope}: ${error.message}`);
}

async function hasValidSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const webp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  return (
    (file.type === "image/jpeg" && jpeg) ||
    (file.type === "image/png" && png) ||
    (file.type === "image/webp" && webp)
  );
}

export async function POST(request: Request) {
  const admin = await getActionAdmin();
  if (!admin.ok) return jsonError(admin.error, 403);

  const formData = await request.formData();
  let historicalJourney: unknown;
  if (formData.has("historicalJourney")) {
    try { historicalJourney = JSON.parse(getFormText(formData, "historicalJourney")); }
    catch { return jsonError("夺冠历程数据无效。", 400); }
  }
  const parsed = hallOfFameEntryInputSchema.safeParse({
    entryId: getFormText(formData, "entryId"),
    resultId: getFormText(formData, "resultId"),
    reviewedCharacterId: getFormText(formData, "reviewedCharacterId"),
    titleOverride: getFormText(formData, "titleOverride"),
    workName: getFormText(formData, "workName"),
    championCommentary: formData.has("championCommentary") ? getFormText(formData, "championCommentary") : undefined,
    historicalJourney,
    useResultPoster: getFormText(formData, "useResultPoster"),
  });
  if (!parsed.success) {
    return jsonError(getValidationMessage(parsed.error), 400);
  }

  const { entryId, resultId, reviewedCharacterId, titleOverride, workName, useResultPoster } = parsed.data;
  const fileValue = formData.get("poster");
  const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null;
  const thumbnailValue = formData.get("thumbnail");
  const thumbnail =
    thumbnailValue instanceof File && thumbnailValue.size > 0
      ? thumbnailValue
      : null;

  if (useResultPoster && file) return jsonError("请选择一种海报来源。", 400);
  if (Boolean(file) !== Boolean(thumbnail)) {
    return jsonError("替换海报时必须同时生成缩略图。", 400);
  }
  if (file && (!allowedTypes.has(file.type) || file.size > HALL_OF_FAME_MAX_FILE_SIZE)) {
    return jsonError("仅支持 20MB 以内的 JPEG、PNG 或 WebP 图片。", 400);
  }
  if (file && !(await hasValidSignature(file))) {
    return jsonError("图片内容与文件格式不匹配。", 400);
  }
  if (
    thumbnail &&
    (!allowedThumbnailTypes.has(thumbnail.type) ||
      thumbnail.size > HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE)
  ) {
    return jsonError("缩略图必须是 320KB 以内的 JPEG 或 WebP 图片。", 400);
  }
  if (thumbnail && !(await hasValidSignature(thumbnail))) {
    return jsonError("缩略图内容与文件格式不匹配。", 400);
  }

  const supabase = createRequiredServiceClient();
  const { data: options, error: resultError } = await supabase.rpc("get_hall_of_fame_result_options", { p_result_id: resultId });
  if (resultError) {
    logServerError("result lookup failed", resultError);
    return jsonError("读取最终排名失败，请稍后重试。", 500);
  }
  const result = options?.[0];
  if (!result) return jsonError("关联的最终排名不存在。", 400);
  if (result.tournament_id && parsed.data.historicalJourney?.length) return jsonError("站内赛事的夺冠历程由比赛记录生成。", 400);
  if (parsed.data.historicalJourney) {
    const opponentNames = await loadJourneyOpponentNames([parsed.data.historicalJourney]).catch(() => null);
    if (!opponentNames) return jsonError("读取对手角色失败，请稍后重试。", 500);
    if (parsed.data.historicalJourney.some(row => row.opponentCharacterId && !opponentNames.has(row.opponentCharacterId))) {
      return jsonError("请选择有效的本站对手角色。", 400);
    }
  }
  if (result.character_id !== reviewedCharacterId) {
    return jsonError("冠军已变更，请刷新后重新核实作品及海报。", 409);
  }

  const { data: duplicate, error: duplicateError } = await supabase.from("hall_of_fame_entries")
    .select("id").eq("result_id", resultId).maybeSingle();
  if (duplicateError) {
    logServerError("duplicate lookup failed", duplicateError);
    return jsonError("验证最终排名关联失败。", 500);
  }
  if (duplicate && duplicate.id !== entryId) return jsonError("该最终排名已收录进冠军殿堂。", 409);

  const { data: existing, error: lookupError } = entryId
    ? await supabase
        .from("hall_of_fame_entries")
        .select(
          "id,updated_at,result_id,reviewed_character_id,champion_commentary,historical_journey,poster_path,poster_mime_type,poster_size,thumbnail_path,thumbnail_mime_type,thumbnail_size",
        )
        .eq("id", entryId)
        .maybeSingle()
    : { data: null, error: null };

  if (lookupError) {
    logServerError("entry lookup failed", lookupError);
    return jsonError("读取冠军殿堂条目失败，请稍后重试。", 500);
  }
  if (entryId && !existing) return jsonError("冠军殿堂条目不存在。", 404);

  const targetEntryId = existing?.id ?? crypto.randomUUID();
  const uploadedPaths: string[] = [];
  async function cleanupUploadedPaths() {
    if (uploadedPaths.length === 0) return;
    const { error } = await supabase.storage
      .from(HALL_OF_FAME_BUCKET)
      .remove(uploadedPaths);
    if (error) logServerError("new asset cleanup failed", error);
  }

  let newPosterPath: string | null = null;
  let newThumbnailPath: string | null = null;
  if (file && thumbnail) {
    const assetId = crypto.randomUUID();
    newPosterPath = `entries/${targetEntryId}/${assetId}.${extensionByType[file.type]}`;
    newThumbnailPath = `entries/${targetEntryId}/${assetId}-thumbnail.${extensionByType[thumbnail.type]}`;

    const { error: posterUploadError } = await supabase.storage
      .from(HALL_OF_FAME_BUCKET)
      .upload(newPosterPath, file, {
        cacheControl: "31536000",
        contentType: file.type,
        upsert: false,
      });
    if (posterUploadError) {
      logServerError("poster upload failed", posterUploadError);
      return jsonError("原图上传失败，请稍后重试。", 500);
    }
    uploadedPaths.push(newPosterPath);

    const { error: thumbnailUploadError } = await supabase.storage
      .from(HALL_OF_FAME_BUCKET)
      .upload(newThumbnailPath, thumbnail, {
        cacheControl: "31536000",
        contentType: thumbnail.type,
        upsert: false,
      });
    if (thumbnailUploadError) {
      logServerError("thumbnail upload failed", thumbnailUploadError);
      await cleanupUploadedPaths();
      return jsonError("缩略图上传失败，请稍后重试。", 500);
    }
    uploadedPaths.push(newThumbnailPath);
  }

  const posterPath = useResultPoster ? null : newPosterPath ?? existing?.poster_path ?? null;
  const thumbnailPath = useResultPoster ? null : newThumbnailPath ?? existing?.thumbnail_path ?? null;
  const sameChampion = existing?.result_id === resultId && existing?.reviewed_character_id === reviewedCharacterId;
  const championCommentary = parsed.data.championCommentary ?? (sameChampion ? existing?.champion_commentary ?? "" : "");
  const journey = result.tournament_id ? [] : parsed.data.historicalJourney ?? (sameChampion ? existing?.historical_journey ?? [] : []);
  const fields = {
    result_id: resultId,
    reviewed_character_id: reviewedCharacterId,
    title_override: titleOverride,
    work_name: workName,
    champion_commentary: championCommentary,
    historical_journey: journey,
    poster_path: posterPath,
    poster_mime_type: posterPath
      ? (file?.type ?? existing?.poster_mime_type) as "image/jpeg" | "image/png" | "image/webp"
      : null,
    poster_size: posterPath ? file?.size ?? existing?.poster_size ?? null : null,
    thumbnail_path: thumbnailPath,
    thumbnail_mime_type: thumbnailPath
      ? (thumbnail?.type ?? existing?.thumbnail_mime_type) as "image/jpeg" | "image/webp"
      : null,
    thumbnail_size: thumbnailPath ? thumbnail?.size ?? existing?.thumbnail_size ?? null : null,
  };

  let saved: { id: string } | null = null;
  let databaseError: { message: string; code?: string } | null = null;
  if (existing) {
    const update = await supabase.from("hall_of_fame_entries").update(fields)
      .eq("id", existing.id).eq("updated_at", existing.updated_at).select("id").maybeSingle();
    saved = update.data;
    databaseError = update.error;
  } else {
    const { data: lastEntry, error: orderError } = await supabase.from("hall_of_fame_entries")
      .select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
    if (orderError) {
      logServerError("sort order lookup failed", orderError);
      await cleanupUploadedPaths();
      return jsonError("读取展示顺序失败，请稍后重试。", 500);
    }
    const insert = await supabase.from("hall_of_fame_entries").insert({
      ...fields,
      id: targetEntryId,
      sort_order: (lastEntry?.sort_order ?? -1) + 1,
      created_by: admin.profile.id,
    }).select("id").single();
    saved = insert.data;
    databaseError = insert.error;
  }

  if (databaseError || !saved) {
    // A failed response may follow a committed write. Never remove an uploaded
    // object until the current database reference is known.
    if (uploadedPaths.length) {
      const { data: latest, error: readError } = await supabase.from("hall_of_fame_entries")
        .select("poster_path,thumbnail_path").eq("id", targetEntryId).maybeSingle();
      if (!readError && latest?.poster_path !== newPosterPath && latest?.thumbnail_path !== newThumbnailPath) {
        await cleanupUploadedPaths();
      }
    }
    if (!databaseError || databaseError.code === "23505")
      return jsonError("条目已被更新或最终排名已收录，请刷新后重试。", 409);
    logServerError("database write failed", databaseError);
    return jsonError("保存冠军殿堂条目失败，请稍后重试。", 500);
  }

  const manualAvailability = posterPath
    ? await supabase.rpc("get_hall_of_fame_poster_options", { p_entry_id: targetEntryId })
    : { data: [], error: null };
  const warnings = hallOfFameIssues(result, {
    workName, hasManualPoster: Boolean(manualAvailability.data?.[0]?.poster_path), reviewedCharacterId,
    hasCuratedContent: Boolean(championCommentary || journey.length),
  });
  if (manualAvailability.error) {
    logServerError("poster availability lookup failed", manualAvailability.error);
    warnings.push("无法验证海报文件，请在管理列表核实");
  } else if (posterPath && !manualAvailability.data?.[0]?.poster_path) {
    warnings.push("手动海报文件缺失，请重新上传或使用赛事海报");
  }
  const replacedPaths = [existing?.poster_path, existing?.thumbnail_path]
    .filter((path): path is string => Boolean(path) && path !== posterPath && path !== thumbnailPath);
  if (replacedPaths.length) {
    const { error: cleanupError } = await supabase.storage.from(HALL_OF_FAME_BUCKET).remove(replacedPaths);
    if (cleanupError) {
      logServerError("old asset cleanup failed", cleanupError);
      warnings.push("旧图片文件清理失败");
    }
  }

  revalidatePath("/hall-of-fame");
  revalidatePath("/admin/hall-of-fame");
  return NextResponse.json({ ok: true, warning: warnings.length ? warnings.join("；") : null });
}
