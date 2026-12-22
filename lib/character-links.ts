import "server-only";
import { candidateDisplayName, type CandidateCharacterLink } from "@/lib/character-names";
import { createRequiredServiceClient, createServiceClient } from "@/lib/supabase/service";
import { getDisplayWorkNames } from "@/lib/character-display-works";
import { fetchRowsByIds } from "@/lib/supabase-pagination";

// Callers supply only candidates or nominations already authorized for display.
// Entry identities are resolved separately because public clients cannot read Entries.
export async function loadCandidateCharacterLinks(candidateIds: string[]): Promise<Map<string, CandidateCharacterLink>> {
  if (!candidateIds.length) return new Map();
  const db = createRequiredServiceClient();
  const { data, error } = await fetchRowsByIds(candidateIds, ids => db.from("candidates")
    .select("id,direct_character_id,tournament_entry_id,entry:tournament_entries!candidates_tournament_entry_id_fkey(character_id,character:characters!tournament_entries_character_id_fkey(name_zh))", { count: "exact" })
    .in("id", ids).order("id"));
  if (error) throw new Error("Failed to resolve candidate character links", { cause: error });
  return new Map(data.map(row => [row.id, {
    characterId: row.entry?.character_id ?? row.direct_character_id,
    tournamentEntryId: row.tournament_entry_id,
    characterName: row.entry?.character?.name_zh ?? null,
  }]));
}

export async function withCandidateDisplayNames<T extends { id: string; name: string }>(candidates: T[]) {
  const links = await loadCandidateCharacterLinks(candidates.map(candidate => candidate.id));
  return candidates.map(candidate => ({
    ...candidate,
    name: candidateDisplayName(candidate.name, links.get(candidate.id)),
  }));
}

export async function withCandidateDisplayWorks<T extends { id: string; name: string }>(candidates: T[]) {
  const links = await loadCandidateCharacterLinks(candidates.map(candidate => candidate.id));
  const characterIds = [...new Set([...links.values()].flatMap(link => link.characterId ? [link.characterId] : []))];
  const db = createServiceClient();
  const profiles = db && characterIds.length ? await fetchRowsByIds(characterIds, ids => db.from("characters")
    .select("id,metadata", { count: "exact" }).in("id", ids).order("id")) : null;
  if (profiles?.error) console.error("Failed to load candidate display works", profiles.error);
  const works = new Map((profiles?.data ?? []).map(profile => [profile.id, getDisplayWorkNames(profile.metadata)]));
  return candidates.map(candidate => {
    const characterId = links.get(candidate.id)?.characterId ?? null;
    return { ...candidate, name: candidateDisplayName(candidate.name, links.get(candidate.id)), characterId, displayWorks: characterId ? works.get(characterId) ?? [] : [] };
  });
}

export async function withNominationCharacterIds<T extends { id: string; status: string; name: string }>(nominations: T[]) {
  if (!nominations.length) return [];
  const db = createRequiredServiceClient();
  const ids = nominations.map(nomination => nomination.id);
  const [selected, admitted] = await Promise.all([
    fetchRowsByIds(ids, batch => db.from("nominations")
      .select("id,selected_character_id", { count: "exact" }).in("id", batch).order("id")),
    fetchRowsByIds(nominations.filter(row => row.status === "approved").map(row => row.id), batch => db.from("candidates")
      .select("id,nomination_id,direct_character_id,entry:tournament_entries!candidates_tournament_entry_id_fkey(character_id,character:characters!tournament_entries_character_id_fkey(name_zh))", { count: "exact" })
      .in("nomination_id", batch).order("id")),
  ]);
  if (selected.error || admitted.error) {
    throw new Error("Failed to resolve nomination character links", { cause: selected.error ?? admitted.error });
  }
  const byNomination = new Map((selected.data ?? []).map(row => [row.id, row.selected_character_id]));
  const admittedNames = new Map<string, string>();
  for (const row of admitted.data ?? []) {
    if (!row.nomination_id) continue;
    byNomination.set(row.nomination_id, row.entry?.character_id ?? row.direct_character_id);
    if (row.entry?.character?.name_zh) admittedNames.set(row.nomination_id, row.entry.character.name_zh);
  }
  return nominations.map(row => ({
    ...row, name: admittedNames.get(row.id) ?? row.name, characterId: byNomination.get(row.id) ?? null,
  }));
}
