import { z } from "zod";

const groupKey = z.enum(["A", "B", "C", "D"]);
const scoreSchema = z.object({
  entryId: z.string().uuid(),
  candidateId: z.string().uuid(),
  score: z.number().nonnegative(),
});
const tallySchema = z.object({
  contestId: z.string().uuid(),
  stageId: z.string().uuid(),
  stageKind: z.string(),
  scores: z.array(scoreSchema),
});
const snapshotSchema = z.object({
  status: z.string(),
  stages: z.array(z.object({
    id: z.string(),
    kind: z.string(),
    contest_id: z.string().nullable(),
    title: z.string().nullable(),
    preliminary_group: z.string().nullable(),
    ended: z.boolean(),
  })),
  matches: z.array(z.object({
    id: z.string(),
    round: z.string(),
    slot: z.number().int(),
    stage_id: z.string().nullable(),
    contest_id: z.string().nullable(),
    left_entry_id: z.string().nullable(),
    right_entry_id: z.string().nullable(),
    winner_entry_id: z.string().nullable(),
    loser_entry_id: z.string().nullable(),
  })),
  decisions: z.array(z.object({
    kind: z.string(),
    stage_id: z.string().nullable(),
    tallies: z.unknown(),
    screening_advancers: z.unknown(),
    preliminary_advancers: z.unknown(),
  })),
  roster: z.array(z.object({
    entry_id: z.string().uuid(),
    candidate_id: z.string().uuid(),
    name: z.string(),
    character_id: z.string().uuid().nullable(),
  })),
  unresolved_candidates: z.array(z.object({ contest_id: z.string(), candidate_id: z.string() })),
});

type Snapshot = z.infer<typeof snapshotSchema>;
type Score = z.infer<typeof scoreSchema>;
type Tally = z.infer<typeof tallySchema>;
type Match = Snapshot["matches"][number];
type Stage = Snapshot["stages"][number];
type GroupKey = z.infer<typeof groupKey>;
type SettledMatch = Match & {
  left_entry_id: string;
  right_entry_id: string;
  winner_entry_id: string;
  loser_entry_id: string;
};
type Placement = {
  tournament_entry_id: string;
  rank_from: number;
  rank_to: number;
  finish_stage: string;
};
type RankingKey = { entryId: string; first: number; second: number };

function exactlyOne<T>(items: T[], message: string): T {
  if (items.length !== 1) throw new Error(message);
  return items[0];
}

function equalIds(left: string[], right: string[]) {
  const expected = new Set(right);
  return left.length === right.length && new Set(left).size === left.length &&
    expected.size === right.length && left.every(id => expected.has(id));
}

function tallyForStage(tallies: Tally[], stage: Stage): Score[] {
  const tally = exactlyOne(tallies.filter(row =>
    row.stageId === stage.id && row.contestId === stage.contest_id && row.stageKind === stage.kind,
  ), `缺少「${stage.title ?? stage.id}」的已确认计票摘要。`);
  if (!stage.ended || tally.scores.length === 0 ||
    new Set(tally.scores.map(row => row.entryId)).size !== tally.scores.length ||
    new Set(tally.scores.map(row => row.candidateId)).size !== tally.scores.length) {
    throw new Error(`「${stage.title ?? stage.id}」的结算名单不完整或有重复。`);
  }
  return tally.scores;
}

function settledRound(
  snapshot: Snapshot, stages: Map<string, Stage>, round: string, label: string, count: number,
): SettledMatch[] {
  const matches = snapshot.matches.filter(match => match.round === round).sort((a, b) => a.slot - b.slot);
  if (matches.length !== count || matches.some((match, index) => match.slot !== index + 1)) {
    throw new Error(`${label}应有 ${count} 场有效比赛，请核对赛程。`);
  }
  return matches.map(match => {
    const stage = stages.get(match.stage_id ?? "");
    const { left_entry_id: left, right_entry_id: right, winner_entry_id: winner, loser_entry_id: loser } = match;
    if (!match.contest_id || stage?.kind !== "knockout" || stage.contest_id !== match.contest_id || !stage.ended ||
      !left || !right || !winner || !loser || !equalIds([left, right], [winner, loser])) {
      throw new Error(`${label}第 ${match.slot} 场尚未结束，或胜负记录与参赛者不符。`);
    }
    return { ...match, left_entry_id: left, right_entry_id: right, winner_entry_id: winner, loser_entry_id: loser };
  });
}

function checkAdvancement(matches: SettledMatch[], expected: string[], label: string) {
  if (!equalIds(matches.flatMap(match => [match.left_entry_id, match.right_entry_id]), expected)) {
    throw new Error(`${label}的参赛名单与已确认的晋级结果不符。`);
  }
}

function rankedPlacements(keys: RankingKey[], base: number, stage: string): Placement[] {
  const ordered = [...keys].sort((a, b) => a.first - b.first || a.second - b.second ||
    a.entryId.localeCompare(b.entryId));
  const rows: Placement[] = [];
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && ordered[end].first === ordered[start].first &&
      ordered[end].second === ordered[start].second) end += 1;
    for (const item of ordered.slice(start, end)) {
      rows.push({
        tournament_entry_id: item.entryId,
        rank_from: base + start, rank_to: base + end - 1, finish_stage: stage,
      });
    }
    start = end;
  }
  return rows;
}

function byScore(scores: Score[]) {
  return scores.map(row => ({ entryId: row.entryId, first: -row.score, second: 0 }));
}

export function calculateTournamentFinalStandings(input: unknown): Placement[] {
  const parsed = snapshotSchema.safeParse(input);
  if (!parsed.success) throw new Error("赛程结算记录不完整，请核对确认名单和角色关联。");
  const snapshot = parsed.data;
  if (snapshot.status !== "completed") throw new Error("请先结算冠军赛和季军赛。");
  const unresolved = snapshot.unresolved_candidates[0];
  if (unresolved) {
    const stage = snapshot.stages.find(item => item.contest_id === unresolved.contest_id);
    throw new Error(`「${stage?.title ?? unresolved.contest_id}」的候选项 ${unresolved.candidate_id} 缺少已确认的参赛关联。`);
  }
  const unlinked = snapshot.roster.find(item => item.character_id === null);
  if (unlinked) throw new Error(`请先为参赛者「${unlinked.name}」关联角色档案。`);

  const screening = exactlyOne(snapshot.stages.filter(stage => stage.kind === "screening"), "缺少唯一的海选场次。");
  const stages = new Map(snapshot.stages.map(stage => [stage.id, stage]));
  const uniqueDecision = (kind: string, label: string) => exactlyOne(
    snapshot.decisions.filter(decision => decision.kind === kind), `缺少唯一有效的${label}记录。`,
  );
  const screeningDecision = uniqueDecision("preliminary_draw", "海选晋级");
  const knockoutDecision = uniqueDecision("knockout_draw", "正赛席位");
  const finalDecision = uniqueDecision("knockout_finalization", "终局结算");
  const screeningTallies = z.tuple([tallySchema]).safeParse(screeningDecision.tallies);
  if (!screeningTallies.success) {
    throw new Error(`缺少「${screening.title ?? screening.id}」的完整有效计票摘要，请核对该届结算依据。`);
  }
  const screeningScores = tallyForStage(screeningTallies.data, screening);
  if (!equalIds(screeningScores.map(row => row.entryId), snapshot.roster.map(row => row.entry_id))) {
    throw new Error("海选有效得分与该次结算的参赛名单不一致。");
  }
  const knockoutTallies = z.array(tallySchema).safeParse(knockoutDecision.tallies);
  if (!knockoutTallies.success || knockoutTallies.data.length < 4) {
    throw new Error("缺少确认正赛席位时的完整预选或加赛计票摘要，请核对该届结算依据。");
  }
  const preliminary = new Map<GroupKey, Score[]>();
  for (const group of groupKey.options) {
    const stage = exactlyOne(snapshot.stages.filter(item =>
      item.kind === "preliminary" && item.preliminary_group === group,
    ), `缺少唯一的预选 ${group} 组场次。`);
    preliminary.set(group, tallyForStage(knockoutTallies.data, stage));
  }
  for (const tally of knockoutTallies.data) {
    const stage = stages.get(tally.stageId);
    if (!stage || !["preliminary", "tiebreaker"].includes(stage.kind)) {
      throw new Error(`正赛席位的计票来源 ${tally.contestId} 已失效。`);
    }
    const scores = tallyForStage(knockoutTallies.data, stage);
    if (stage.kind === "tiebreaker") {
      const group = groupKey.safeParse(stage.preliminary_group);
      const expected = group.success && preliminary.get(group.data);
      if (!expected || scores.some(score => !expected.some(row => row.entryId === score.entryId))) {
        throw new Error(`「${stage.title ?? stage.id}」的加赛选手不属于对应的预选组。`);
      }
    }
  }

  const screeningAdvancers = z.array(z.object({ candidateId: z.string() })).safeParse(screeningDecision.screening_advancers);
  const preliminaryIds = [...preliminary.values()].flat().map(row => row.entryId);
  const screeningCandidateByEntry = new Map(screeningScores.map(row => [row.entryId, row.candidateId]));
  if (!screeningAdvancers.success || !equalIds(preliminaryIds.map(id => screeningCandidateByEntry.get(id) ?? ""),
    screeningAdvancers.data.map(row => row.candidateId))) {
    throw new Error("预选有效名单与海选晋级记录不一致，请核对预选缺项或重复选手。");
  }

  const finalists = z.array(z.object({
    entryId: z.string(), preliminaryGroup: groupKey, preliminaryRank: z.number().int().min(1).max(4),
    isGroupWinner: z.boolean(),
  })).length(16).safeParse(knockoutDecision.preliminary_advancers);
  if (!finalists.success) throw new Error("正赛晋级记录缺少 16 名选手或最终组内名次。");
  for (const [group, scores] of preliminary) {
    const qualifiers = finalists.data.filter(row => row.preliminaryGroup === group);
    if (qualifiers.length !== 4 || new Set(qualifiers.map(row => row.preliminaryRank)).size !== 4 ||
      qualifiers.some(row => !scores.some(score => row.entryId === score.entryId) ||
        row.isGroupWinner !== (row.preliminaryRank === 1))) {
      throw new Error(`预选 ${group} 组的四个正赛席位与有效选手名单不一致。`);
    }
  }
  const finalistRanks = new Map(finalists.data.map(row => [row.entryId, row.preliminaryRank]));
  const ro16 = settledRound(snapshot, stages, "round_of_16", "16 强赛", 8);
  const quarterfinals = settledRound(snapshot, stages, "quarterfinal", "四分之一决赛", 4);
  const semifinals = settledRound(snapshot, stages, "semifinal", "半决赛", 2);
  const finals = settledRound(snapshot, stages, "final", "冠军赛", 1);
  const bronze = settledRound(snapshot, stages, "third_place", "季军赛", 1);
  if (snapshot.matches.length !== 16 || finalDecision.stage_id !== finals[0].stage_id ||
    new Set(snapshot.matches.map(match => match.contest_id)).size !== 16) {
    throw new Error("淘汰赛场次与终局结算记录不一致。");
  }

  checkAdvancement(ro16, finalists.data.map(row => row.entryId), "16 强赛");
  checkAdvancement(quarterfinals, ro16.map(match => match.winner_entry_id), "四分之一决赛");
  checkAdvancement(semifinals, quarterfinals.map(match => match.winner_entry_id), "半决赛");
  checkAdvancement(finals, semifinals.map(match => match.winner_entry_id), "冠军赛");
  checkAdvancement(bronze, semifinals.map(match => match.loser_entry_id), "季军赛");

  const preliminaryStops = [...preliminary.values()].flatMap(scores =>
    rankedPlacements(byScore(scores.filter(score => !finalistRanks.has(score.entryId))), 5, "预选赛")
      .map(row => ({ entryId: row.tournament_entry_id, first: row.rank_from, second: row.rank_to })),
  );
  const preliminarySet = new Set(preliminaryIds);
  const placements: Placement[] = [
    { tournament_entry_id: finals[0].winner_entry_id, rank_from: 1, rank_to: 1, finish_stage: "萌王" },
    { tournament_entry_id: finals[0].loser_entry_id, rank_from: 2, rank_to: 2, finish_stage: "准萌" },
    { tournament_entry_id: bronze[0].winner_entry_id, rank_from: 3, rank_to: 3, finish_stage: "季军" },
    { tournament_entry_id: bronze[0].loser_entry_id, rank_from: 4, rank_to: 4, finish_stage: "殿军" },
    ...rankedPlacements(quarterfinals.map(match => (
      { entryId: match.loser_entry_id, first: 0, second: 0 }
    )), 5, "八强"),
    ...rankedPlacements(ro16.map(match => (
      { entryId: match.loser_entry_id, first: finalistRanks.get(match.loser_entry_id)!, second: 0 }
    )), 9, "十六强"),
    ...rankedPlacements(preliminaryStops, 17, "预选赛"),
    ...rankedPlacements(byScore(screeningScores.filter(score => !preliminarySet.has(score.entryId))),
      preliminaryIds.length + 1, "海选赛"),
  ];
  if (!equalIds(placements.map(row => row.tournament_entry_id), screeningScores.map(row => row.entryId))) {
    throw new Error("最终名次与海选有效名单不一致。");
  }
  return placements;
}
