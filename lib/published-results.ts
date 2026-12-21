import "server-only";

import { cache } from "react";
import type { ResultDetail } from "@/lib/competition-results";
import { createPublicClient } from "@/lib/supabase/public";

export const getPublishedResult = cache(async (id: string): Promise<ResultDetail | null> => {
  const db = createPublicClient();
  const { data, error } = await db.rpc("get_published_result", { p_result_id: id });
  if (error) throw new Error("读取最终排名失败。", { cause: error });
  return data as unknown as ResultDetail | null;
});

export async function getPublishedTournamentResult(tournamentId: string) {
  const db = createPublicClient();
  const { data, error } = await db.from("results").select("id").eq("tournament_id", tournamentId)
    .eq("status", "published").maybeSingle();
  if (error) throw new Error("读取赛事最终排名失败。", { cause: error });
  return data ? getPublishedResult(data.id) : null;
}

export async function getPublishedTournamentHistory(): Promise<ResultDetail[]> {
  const { data, error } = await createPublicClient().rpc("get_published_tournament_history");
  if (error) throw new Error("读取历届赛事总览失败。", { cause: error });
  return data as unknown as ResultDetail[];
}

export async function loadPublishedResults(ids: string[]) {
  const results = await Promise.all(ids.map(async id => {
    const result = await getPublishedResult(id).catch(error => {
      console.error("[result-embed] lookup failed", error);
      return null;
    });
    return [id, result] as const;
  }));
  return Object.fromEntries(results);
}
