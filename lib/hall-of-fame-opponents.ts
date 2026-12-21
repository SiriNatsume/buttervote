import "server-only";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchRowsByIds } from "@/lib/supabase-pagination";
import type { HistoricalHallOfFameJourneyRow, HallOfFameJourneyRow } from "@/lib/types";

export async function loadJourneyOpponentNames(journeys: HistoricalHallOfFameJourneyRow[][]) {
  const ids = journeys.flatMap(rows => rows.flatMap(row => row.opponentCharacterId ? [row.opponentCharacterId] : []));
  if (!ids.length) return new Map<string, string>();
  const db = createRequiredServiceClient();
  const result = await fetchRowsByIds(ids, batch => db.from("characters").select("id,name_zh").in("id", batch).order("id"));
  if (result.error) throw new Error("读取夺冠历程对手失败。", { cause: result.error });
  return new Map(result.data.map(character => [character.id, character.name_zh]));
}

export function resolveJourneyOpponents(rows: HistoricalHallOfFameJourneyRow[], names: ReadonlyMap<string, string>): HallOfFameJourneyRow[] {
  return rows.map(row => {
    const name = row.opponentCharacterId ? names.get(row.opponentCharacterId) : undefined;
    return { ...row, opponentCharacterId: name ? row.opponentCharacterId : null, opponent: name ?? (row.opponentCharacterId ? "已删除角色" : "") };
  });
}
