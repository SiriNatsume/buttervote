import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { calculateTournamentFinalStandings } from "@/lib/tournament-final-standings";

function completedTournament() {
  const stage = (kind: string, title: string, group?: string) => ({
    id: randomUUID(), contest_id: randomUUID(), kind, title, ended: true, preliminary_group: group ?? null,
  });
  const [a, b, c, d] = ["A", "B", "C", "D"].map(group => ({
    group,
    entries: Array.from({ length: 6 }, () => randomUUID()),
    stage: stage("preliminary", `预选 ${group} 组`, group),
  }));
  const groups = [a, b, c, d];
  const prelimEntries = groups.flatMap(group => group.entries);
  const seaLosers = [randomUUID(), randomUUID()];
  const qualified = groups.flatMap(group => group.entries.slice(0, 4).map((entryId, index) => ({
    entryId, preliminaryGroup: group.group, preliminaryRank: index + 1, isGroupWinner: index === 0,
  })));
  const screening = stage("screening", "海选");
  const scores = (source: ReturnType<typeof stage>, entries: string[], points: number[]) => ({
    stageId: source.id, stageKind: source.kind, contestId: source.contest_id,
    scores: entries.map((entryId, index) => ({ entryId, score: points[index], candidateId: randomUUID() })),
  });
  const screeningTally = scores(screening, [...prelimEntries, ...seaLosers], [...prelimEntries.map(() => 15), 0, 0]);
  const prelimTallies = groups.map((group, index) => scores(
    group.stage, group.entries, [12, 10, 8, 6, 4, index < 2 ? 2 : 4],
  ));
  const tiebreakers = [stage("tiebreaker", "A 组第一加赛", "A"), stage("tiebreaker", "A 组晋级加赛", "A")];
  const tiebreakerTallies = tiebreakers.map(tie => scores(tie, a.entries.slice(0, 5), [3, 2, 2, 1, 0]));
  const match = (round: string, slot: number, left: string, right: string) => {
    const source = stage("knockout", `${round} ${slot}`);
    return {
      source,
      match: {
        id: randomUUID(), stage_id: source.id, contest_id: source.contest_id, round, slot,
        left_entry_id: left, right_entry_id: right, winner_entry_id: left, loser_entry_id: right,
      },
    };
  };
  const ro16 = groups.flatMap(({ entries: [first, second, third, fourth] }, index) => [
    match("round_of_16", index * 2 + 1, first, second),
    match("round_of_16", index * 2 + 2, third, fourth),
  ]);
  const quarters = groups.map(({ entries: [first, , third] }, index) => match("quarterfinal", index + 1, first, third));
  const semifinals = [
    match("semifinal", 1, a.entries[0], b.entries[0]),
    match("semifinal", 2, c.entries[0], d.entries[0]),
  ];
  const final = match("final", 1, a.entries[0], c.entries[0]);
  const bronze = match("third_place", 1, b.entries[0], d.entries[0]);
  const knockout = [...ro16, ...quarters, ...semifinals, final, bronze];

  const snapshot = {
    status: "completed",
    stages: [screening, ...groups.map(group => group.stage), ...tiebreakers, ...knockout.map(item => item.source)],
    matches: knockout.map(item => item.match),
    decisions: [
      {
        kind: "preliminary_draw", stage_id: a.stage.id, tallies: [screeningTally],
        screening_advancers: screeningTally.scores.slice(0, prelimEntries.length).map(({ candidateId }) => ({ candidateId })),
      },
      {
        kind: "knockout_draw", stage_id: ro16[0].source.id,
        tallies: [...prelimTallies, ...tiebreakerTallies], preliminary_advancers: qualified,
      },
      { kind: "knockout_finalization", stage_id: final.source.id, tallies: [] },
    ],
    roster: screeningTally.scores.map(({ entryId, candidateId }, index) => ({
      entry_id: entryId, candidate_id: candidateId, name: `选手 ${index + 1}`, character_id: randomUUID(),
    })),
    unresolved_candidates: [],
  };
  return { snapshot, groups, seaLosers, bronze, tiebreakers };
}

test("final standings reserve four preliminary seats, then order tied ranks by both endpoints across groups", () => {
  const { snapshot, groups, seaLosers } = completedTournament();
  const results = calculateTournamentFinalStandings(snapshot);
  const rank = (entry: string) => {
    const result = results.find(row => row.tournament_entry_id === entry)!;
    return [result.rank_from, result.rank_to];
  };
  const [a, b, c, d] = groups;
  assert.deepEqual(results.slice(0, 4), [
    { tournament_entry_id: a.entries[0], rank_from: 1, rank_to: 1, finish_stage: "萌王" },
    { tournament_entry_id: c.entries[0], rank_from: 2, rank_to: 2, finish_stage: "准萌" },
    { tournament_entry_id: b.entries[0], rank_from: 3, rank_to: 3, finish_stage: "季军" },
    { tournament_entry_id: d.entries[0], rank_from: 4, rank_to: 4, finish_stage: "殿军" },
  ]);
  for (const group of groups) {
    assert.deepEqual(rank(group.entries[2]), [5, 8]);
    assert.deepEqual(rank(group.entries[1]), [9, 12]);
    assert.deepEqual(rank(group.entries[3]), [13, 16]);
  }
  for (const group of [a, b]) {
    assert.deepEqual(rank(group.entries[4]), [17, 18]);
    assert.deepEqual(rank(group.entries[5]), [23, 24]);
  }
  for (const group of [c, d]) {
    assert.deepEqual(rank(group.entries[4]), [19, 22]);
    assert.deepEqual(rank(group.entries[5]), [19, 22]);
  }
  assert.deepEqual(seaLosers.map(rank), [[25, 26], [25, 26]]);
  assert.deepEqual(results.slice(4).map(row => row.finish_stage), [
    ...Array(4).fill("八强"),
    ...Array(8).fill("十六强"),
    ...Array(8).fill("预选赛"),
    ...Array(2).fill("海选赛"),
  ]);
  assert.equal(results.length, 26);
  assert.equal(new Set(results.map(row => row.tournament_entry_id)).size, 26);
});

test("a missing bronze match or a semifinal loser in the championship blocks generation", () => {
  const { snapshot, groups, bronze } = completedTournament();
  const withoutBronze = { ...snapshot, matches: snapshot.matches.filter(match => match.id !== bronze.match.id) };
  assert.throws(() => calculateTournamentFinalStandings(withoutBronze), /季军赛应有 1 场/);
  const final = snapshot.matches.find(match => match.round === "final")!;
  final.right_entry_id = groups[3].entries[0];
  final.loser_entry_id = final.right_entry_id;
  assert.throws(() => calculateTournamentFinalStandings(snapshot), /冠军赛的参赛名单/);
});

test("an incomplete effective preliminary field or a withdrawn used tiebreaker cannot create a partial result", () => {
  const { snapshot, groups, tiebreakers } = completedTournament();
  const usedTie = tiebreakers[0];
  assert.throws(() => calculateTournamentFinalStandings({
    ...snapshot, stages: snapshot.stages.filter(stage => stage.id !== usedTie.id),
  }), /计票来源.*已失效/);
  const decision = snapshot.decisions.find(decision => decision.kind === "knockout_draw")!;
  const tally = decision.tallies.find(tally => tally.stageId === groups[0].stage.id)!;
  tally.scores.pop();
  assert.throws(() => calculateTournamentFinalStandings(snapshot), /加赛选手不属于|预选有效名单/);
});

test("old draws with missing score snapshots require reconciliation", () => {
  const { snapshot } = completedTournament();
  const oldDraw = snapshot.decisions.find(decision => decision.kind === "preliminary_draw")!;
  oldDraw.tallies = [];
  assert.throws(() => calculateTournamentFinalStandings(snapshot), /海选.*完整有效计票摘要/);
});
