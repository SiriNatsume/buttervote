import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { getDisplayWorkNames } from "@/lib/character-display-works";
import { fetchRowsByIds } from "@/lib/supabase-pagination";

// Callers supply only candidates or nominations already authorized for display.
// Entry identities are resolved separately because public clients cannot read Entries.
export async function loadCandidateCharacterLinks(candidateIds: string[]): Promise<Map<string, {
  characterId: string | null;
  tournamentEntryId: string | null;
}>> {
  if (!candidateIds.length) return new Map();
  const db = createServiceClient();
  if (!db) return new Map();
  const { data, error } = await fetchRowsByIds(candidateIds, ids => db.from("candidates")
    .select("id,direct_character_id,tournament_entry_id,entry:tournament_entries!candidates_tournament_entry_id_fkey(character_id)", { count: "exact" })
    .in("id", ids).order("id"));
  if (error) console.error("Failed to resolve candidate character links", error);
  return new Map((data ?? []).map(row => [row.id, {
    characterId: row.entry?.character_id ?? row.direct_character_id,
    tournamentEntryId: row.tournament_entry_id,
  }]));
}

export async function loadCandidateCharacterIds(candidateIds: string[]) {
  const links = await loadCandidateCharacterLinks(candidateIds);
  return new Map([...links].map(([id, link]) => [id, link.characterId]));
}

export async function withCandidateDisplayWorks<T extends { id: string }>(candidates: T[]) {
  const links = await loadCandidateCharacterLinks(candidates.map(candidate => candidate.id));
  const characterIds = [...new Set([...links.values()].flatMap(link => link.characterId ? [link.characterId] : []))];
  const db = createServiceClient();
  const profiles = db && characterIds.length ? await fetchRowsByIds(characterIds, ids => db.from("characters")
    .select("id,metadata", { count: "exact" }).in("id", ids).order("id")) : null;
  if (profiles?.error) console.error("Failed to load candidate display works", profiles.error);
  const works = new Map((profiles?.data ?? []).map(profile => [profile.id, getDisplayWorkNames(profile.metadata)]));
  return candidates.map(candidate => {
    const characterId = links.get(candidate.id)?.characterId ?? null;
    return { ...candidate, characterId, displayWorks: characterId ? works.get(characterId) ?? [] : [] };
  });
}

export async function withNominationCharacterIds<T extends { id: string; status: string }>(nominations: T[]) {
  if (!nominations.length) return [];
  const db = createServiceClient();
  if (!db) return nominations.map(row => ({ ...row, characterId: null }));
  const ids = nominations.map(nomination => nomination.id);
  const [selected, admitted] = await Promise.all([
    fetchRowsByIds(ids, batch => db.from("nominations")
      .select("id,selected_character_id", { count: "exact" }).in("id", batch).order("id")),
    fetchRowsByIds(nominations.filter(row => row.status === "approved").map(row => row.id), batch => db.from("candidates")
      .select("id,nomination_id,direct_character_id,entry:tournament_entries!candidates_tournament_entry_id_fkey(character_id)", { count: "exact" })
      .in("nomination_id", batch).order("id")),
  ]);
  if (selected.error || admitted.error) console.error("Failed to resolve nomination character links", selected.error ?? admitted.error);
  const byNomination = new Map((selected.data ?? []).map(row => [row.id, row.selected_character_id]));
  for (const row of admitted.data ?? []) {
    if (row.nomination_id) byNomination.set(row.nomination_id, row.entry?.character_id ?? row.direct_character_id);
  }
  return nominations.map(row => ({ ...row, characterId: byNomination.get(row.id) ?? null }));
}
