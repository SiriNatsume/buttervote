import type { ContestCallingEventPayload } from "@/lib/contest-calling";

export type CandidateCharacterLink = {
  characterId: string | null;
  tournamentEntryId: string | null;
  characterName: string | null;
};

// Only an admitted tournament Entry owns the candidate's current identity.
export function candidateDisplayName(snapshotName: string, link: CandidateCharacterLink | undefined): string {
  return link?.tournamentEntryId && link.characterName ? link.characterName : snapshotName;
}

// Calling event snapshots retain their original scores, positions and names in storage.
export function callingEventDisplayNames(
  event: ContestCallingEventPayload | null,
  links: ReadonlyMap<string, CandidateCharacterLink>,
): ContestCallingEventPayload | null {
  if (!event) return null;
  return {
    ...event,
    candidateSnapshot: {
      ...event.candidateSnapshot,
      name: candidateDisplayName(event.candidateSnapshot.name, links.get(event.candidateSnapshot.candidateId)),
    },
    scores: event.scores.map(score => ({
      ...score,
      name: candidateDisplayName(score.name, links.get(score.candidateId)),
    })),
  };
}
