import { NextResponse } from "next/server";
import { z } from "zod";
import { loadPublicTournamentEntryContestHistory } from "@/lib/character-history";
import { formatChampionJourney } from "@/lib/hall-of-fame-journey";
import { createPublicClient } from "@/lib/supabase/public";
import { hallOfFameJourneySchema } from "@/lib/validation/hall-of-fame";
import { loadJourneyOpponentNames, resolveJourneyOpponents } from "@/lib/hall-of-fame-opponents";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "条目不存在。" }, { status: 404, headers });
  const db = createPublicClient();
  try {
    const readEntry = async () => {
      const { data, error } = await db.rpc("get_public_hall_of_fame", { p_entry_id: id.data });
      if (error) throw error;
      return data?.[0];
    };
    const entry = await readEntry();
    if (!entry) return NextResponse.json({ error: "条目不存在。" }, { status: 404, headers });
    if (!entry.tournament_id) {
      const rows = hallOfFameJourneySchema.catch([]).parse(entry.historical_journey);
      return NextResponse.json({ items: resolveJourneyOpponents(rows, await loadJourneyOpponentNames([rows])).reverse() }, { headers });
    }
    const history = entry.tournament_entry_id ? await loadPublicTournamentEntryContestHistory(entry.tournament_entry_id, entry.tournament_id) : [];
    const current = await readEntry();
    if (!current || current.result_id !== entry.result_id || current.character_id !== entry.character_id || current.tournament_entry_id !== entry.tournament_entry_id) {
      return NextResponse.json({ error: "条目已变更。" }, { status: 404, headers });
    }
    return NextResponse.json({ items: formatChampionJourney(history) }, { headers });
  } catch (error) {
    console.error("[hall-of-fame] journey lookup failed", error);
    return NextResponse.json({ error: "夺冠历程暂时无法读取。" }, { status: 500, headers });
  }
}
