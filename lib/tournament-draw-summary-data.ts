import "server-only";
import { loadCandidateCharacterLinks } from "@/lib/character-links";
import { candidateDisplayName } from "@/lib/character-names";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchRowsByIds } from "@/lib/supabase-pagination";
import { buildPublicDrawSummaries, type PublicLog } from "@/lib/tournament-draw-summary";
import type { TournamentStageKind } from "@/lib/types";

export async function loadPublicDrawSummaries(logs: readonly PublicLog[], stageKind: TournamentStageKind) {
  const candidateIds = new Set<string>();
  const entryIds = new Set<string>();
  // Collect the identities present in the existing draw projection, without
  // changing its public shape or returning internal IDs to the browser.
  buildPublicDrawSummaries(logs, stageKind, (name, candidateId, entryId) => {
    if (candidateId) candidateIds.add(candidateId);
    if (entryId) entryIds.add(entryId);
    return name;
  });
  const [links, entries] = await Promise.all([
    loadCandidateCharacterLinks([...candidateIds]),
    fetchRowsByIds([...entryIds], ids => createRequiredServiceClient().from("tournament_entries")
      .select("id,character:characters!tournament_entries_character_id_fkey(name_zh)", { count: "exact" })
      .in("id", ids).order("id")),
  ]);
  if (entries.error) throw new Error("Failed to resolve draw participant names", { cause: entries.error });
  const namesByEntry = new Map(entries.data.map(entry => [entry.id, entry.character?.name_zh]));
  return buildPublicDrawSummaries(logs, stageKind, (name, candidateId, entryId) => {
    if (entryId) return namesByEntry.get(entryId) ?? name;
    return candidateDisplayName(name, candidateId ? links.get(candidateId) : undefined);
  });
}
