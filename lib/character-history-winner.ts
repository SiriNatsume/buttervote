import type { TallyResult } from "@/lib/tally";
import type { TournamentMatch } from "@/lib/types";

type DuelCandidate = Pick<TallyResult, "candidateId" | "position"> & {
  tournamentEntryId: string | null | undefined;
};

// Null means the contest was confirmed to have no knockout match. Undefined
// means the outcome could not be established (for example, a failed lookup).
export function resolveDuelWinnerCandidateId(
  candidates: readonly DuelCandidate[],
  match: Pick<TournamentMatch, "winner_entry_id" | "loser_entry_id"> | null | undefined,
): string | null {
  if (candidates.length !== 2 || match === undefined) return null;
  if (match === null) {
    return candidates.every(candidate => candidate.tournamentEntryId === null)
      ? candidates.find(candidate => candidate.position === 1)?.candidateId ?? null
      : null;
  }

  const { winner_entry_id: winnerEntryId, loser_entry_id: loserEntryId } = match;
  if (!winnerEntryId || !loserEntryId || winnerEntryId === loserEntryId) return null;
  const winner = candidates.find(candidate => candidate.tournamentEntryId === winnerEntryId);
  const loser = candidates.find(candidate => candidate.tournamentEntryId === loserEntryId);
  return winner && loser ? winner.candidateId : null;
}
