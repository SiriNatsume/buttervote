"use server";

import { revalidatePath } from "next/cache";
import { getActionAdmin } from "@/lib/auth";
import { HISTORY_OVERVIEW_SETTING, historyOverviewSchema } from "@/lib/history-overview";
import { HISTORY_OVERVIEW_HREF } from "@/lib/navigation-layout";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { fetchRowsByIds } from "@/lib/supabase-pagination";

export async function updateHistoryOverviewAction(form: FormData) {
  const admin = await getActionAdmin();
  if (!admin.ok) return admin;
  const config = historyOverviewSchema.safeParse({ resultIds: form.getAll("resultId") });
  if (!config.success) return { ok: false, error: "请选择有效且不重复的最终排名。" };

  const resultIds = config.data.resultIds;
  const db = createRequiredServiceClient();
  const results = await fetchRowsByIds(resultIds, ids => db.from("results").select("id").in("id", ids).order("id"));
  if (results.error) return { ok: false, error: "无法确认最终排名，请稍后重试。" };
  if (results.data.length !== resultIds.length) return { ok: false, error: "列表中有已删除的最终排名，请移除后重试。" };

  const supabase = await createServerDataClient();
  const revision = form.get("revision");
  const saved = typeof revision === "string" && revision
    ? await supabase.from("site_settings").update({ value: config.data }).eq("key", HISTORY_OVERVIEW_SETTING)
      .eq("updated_at", revision).select("key").maybeSingle()
    : await supabase.from("site_settings").insert({ key: HISTORY_OVERVIEW_SETTING, value: config.data }).select("key").maybeSingle();
  if (saved.error?.code === "23505" || !saved.error && !saved.data) return { ok: false, error: "总览设置已更新，请刷新后重试。" };
  if (saved.error) return { ok: false, error: "保存总览设置失败，请稍后重试。" };

  revalidatePath(HISTORY_OVERVIEW_HREF);
  revalidatePath("/admin/history");
  return { ok: true, message: "历届赛事总览已保存。" };
}
