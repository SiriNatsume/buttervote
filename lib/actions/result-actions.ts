"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toUserFacingError } from "@/lib/action-error";
import { getActionAdmin } from "@/lib/auth";
import { resultDisplayGroupsSchema, type ResultDisplayGroup } from "@/lib/result-display-groups";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { calculateTournamentFinalStandings } from "@/lib/tournament-final-standings";

const boardTitle = z.string().trim().min(1, "请输入榜单标题。").max(160);
const boardVersion = z.object({ id: z.string().uuid(), revision: z.coerce.number().int().positive() });
const rank = z.coerce.number().int().min(1).max(2147483647);

const placement = z.object({
  character_id: z.string().uuid().nullable(),
  tournament_entry_id: z.string().uuid().nullable(),
  rank_from: rank,
  rank_to: rank,
  finish_stage: z.string().trim().max(80).optional(),
  display_name: z.string().trim().max(160),
}).refine(row => row.rank_to >= row.rank_from, "名次终点不能小于起点。");

function refreshResult(id: string) {
  revalidatePath("/");
  revalidatePath("/admin/results");
  revalidatePath("/hall-of-fame");
  revalidatePath("/admin/hall-of-fame");
  revalidatePath("/history");
  revalidatePath("/admin/history");
  revalidatePath("/characters/[id]", "page");
  revalidatePath("/groups/[id]", "page");
  revalidatePath("/pages/[slug]", "page");
  revalidatePath(`/admin/results/${id}`);
  revalidatePath(`/results/${id}`);
}

export async function createHistoricalResultAction(form: FormData) {
  const admin = await getActionAdmin();
  if (!admin.ok) return admin;
  const title = boardTitle.safeParse(form.get("title"));
  if (!title.success) return { ok: false, error: "请输入 1–160 字的榜单标题。" };

  const db = createRequiredServiceClient();
  const { data, error } = await db.rpc("create_historical_result", { p_title: title.data });
  if (error || !data) return { ok: false, error: toUserFacingError(error?.message) };
  refreshResult(data);
  return { ok: true, message: "历史榜单草稿已创建。", redirectTo: `/admin/results/${data}` };
}

export async function saveResultAction(form: FormData) {
  const admin = await getActionAdmin();
  if (!admin.ok) return admin;
  const board = boardVersion.extend({
    title: boardTitle,
    eventDate: z.string().date().nullable(),
    pageId: z.string().uuid().nullable(),
  }).safeParse({
    id: form.get("id"),
    revision: form.get("revision"),
    title: form.get("title"),
    eventDate: form.get("eventDate") || null,
    pageId: form.get("pageId") || null,
  });
  if (!board.success) return { ok: false, error: "请检查榜单标题、日期和结果页。" };

  const isHistorical = form.get("kind") === "historical";
  const rows = z.array(placement).safeParse(form.getAll("placement").map(identity => ({
    character_id: isHistorical ? identity : null,
    tournament_entry_id: isHistorical ? null : identity,
    rank_from: form.get(`from:${identity}`),
    rank_to: form.get(`to:${identity}`),
    finish_stage: form.get(`stage:${identity}`) ?? undefined,
    display_name: form.get(`name:${identity}`) ?? "",
  })));
  if (!rows.success) return { ok: false, error: "请检查名次区间和明细内容。名次须为正整数。" };

  let displayGroups: ResultDisplayGroup[] | undefined;
  const groupInput = form.get("displayGroups");
  if (groupInput !== null) {
    let value: unknown;
    try {
      value = JSON.parse(String(groupInput));
    } catch {
      return { ok: false, error: "排名分组格式无效。" };
    }
    const parsedGroups = resultDisplayGroupsSchema.safeParse(value);
    if (!parsedGroups.success) return { ok: false, error: "请检查分组名称和名次区间，区间不能重叠。" };
    displayGroups = parsedGroups.data;
  }

  const { id, revision, title, eventDate, pageId } = board.data;
  const db = createRequiredServiceClient();
  const { error } = await db.rpc("save_result", {
    p_result_id: id, p_revision: revision, p_title: title,
    p_event_date: eventDate, p_page_id: pageId, p_placements: rows.data,
    ...(displayGroups !== undefined ? { p_display_groups: displayGroups } : {}),
  });
  if (error) return { ok: false, error: toUserFacingError(error.message) };
  refreshResult(id);
  return { ok: true, message: "榜单已保存。" };
}

export async function setResultPublicationAction(form: FormData) {
  const admin = await getActionAdmin();
  if (!admin.ok) return admin;
  const board = boardVersion.extend({ publish: z.enum(["publish", "withdraw"]) }).safeParse({
    id: form.get("id"), revision: form.get("revision"), publish: form.get("publication"),
  });
  if (!board.success) return { ok: false, error: "发布请求有误，请刷新后重试。" };

  const { id, revision, publish } = board.data;
  const db = createRequiredServiceClient();
  const { error } = await db.rpc("set_result_publication", {
    p_result_id: id, p_revision: revision, p_publish: publish === "publish",
  });
  if (error) return { ok: false, error: toUserFacingError(error.message) };
  refreshResult(id);
  return { ok: true, message: publish === "publish" ? "榜单已发布。" : "榜单已撤回为待发布。" };
}

export async function generateTournamentResultAction(form: FormData) {
  const admin = await getActionAdmin();
  if (!admin.ok) return admin;
  const id = z.string().uuid().safeParse(form.get("tournamentId"));
  if (!id.success) return { ok: false, error: "赛事 ID 无效。" };

  const db = createRequiredServiceClient();
  const { data, error } = await db.rpc("get_tournament_result_input", { p_tournament_id: id.data });
  if (error) return { ok: false, error: toUserFacingError(error.message) };
  const source = z.union([
    z.object({ resultId: z.string().uuid() }),
    z.object({ revision: z.string(), snapshot: z.unknown() }),
  ]).safeParse(data);
  if (!source.success) return { ok: false, error: "读取赛事结算依据失败。" };
  if ("resultId" in source.data) {
    return { ok: true, message: "已打开该赛事的榜单。", redirectTo: `/admin/results/${source.data.resultId}` };
  }
  try {
    const placements = calculateTournamentFinalStandings(source.data.snapshot);
    const generated = await db.rpc("create_generated_result", {
      p_tournament_id: id.data, p_input_revision: source.data.revision, p_placements: placements,
    });
    if (generated.error || !generated.data) return { ok: false, error: toUserFacingError(generated.error?.message) };
    refreshResult(generated.data);
    revalidatePath("/admin/tournaments");
    return { ok: true, message: "已打开该赛事的榜单。", redirectTo: `/admin/results/${generated.data}` };
  } catch (error) {
    return { ok: false, error: toUserFacingError(error instanceof Error ? error.message : null) };
  }
}
