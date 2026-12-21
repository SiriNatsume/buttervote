import assert from "node:assert/strict";
import test from "node:test";
import { resolveDuelWinnerCandidateId } from "@/lib/character-history-winner";
import { rankTallyResults } from "@/lib/tally";
import { resolveKnockoutMatch } from "@/lib/tournament-rules";

const score = {
  score: 10, normalScore: 10, loveScore: 0, loveBaseScore: 0, loveVoteCount: 0,
};
const tallies = rankTallyResults([
  { ...score, candidateId: "a", name: "A", lastVoteAt: "2026-12-01T00:00:00Z" },
  { ...score, candidateId: "b", name: "B", lastVoteAt: "2026-12-01T00:01:00Z" },
]);
const candidates = tallies.map(row => ({ ...row, tournamentEntryId: `entry-${row.candidateId}` }));
const match = { winner_entry_id: "entry-b", loser_entry_id: "entry-a" };

test("a tied knockout highlights the settled winner even when tally position favors the loser", () => {
  assert.equal(tallies[0].candidateId, "a");
  assert.equal(resolveKnockoutMatch(tallies, { headToHeadWinnerId: "b" }).winner?.candidateId, "b");
  assert.equal(resolveDuelWinnerCandidateId(candidates, match), "b");
});

test("unresolved or inconsistent tournament outcomes suppress duel winner highlighting", () => {
  assert.equal(resolveDuelWinnerCandidateId(candidates, { winner_entry_id: null, loser_entry_id: null }), null);
  assert.equal(resolveDuelWinnerCandidateId(candidates, { ...match, loser_entry_id: "different-entry" }), null);
  assert.equal(resolveDuelWinnerCandidateId(candidates, undefined), null);
  assert.equal(resolveDuelWinnerCandidateId(candidates, null), null);
  assert.equal(resolveDuelWinnerCandidateId([{ ...candidates[0], tournamentEntryId: undefined }, candidates[1]], match), null);
});

test("a confirmed standalone duel retains the ordinary tally winner", () => {
  const standalone = candidates.map(candidate => ({ ...candidate, tournamentEntryId: null }));
  assert.equal(resolveDuelWinnerCandidateId(standalone, null), "a");
  assert.equal(resolveDuelWinnerCandidateId(standalone, undefined), null);
});
