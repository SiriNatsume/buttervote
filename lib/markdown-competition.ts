import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { unified } from "unified";
import { parseDocument } from "yaml";
import { z } from "zod";

export const competitionLanguages = ["match", "bracket", "match-table", "swiss-table"] as const;
type CompetitionLanguage = typeof competitionLanguages[number];
export const MAX_COMPETITION_CHARACTERS = 1000;

const characterId = z.string().uuid().transform(id => id.toLowerCase());
const label = z.string().trim().min(1).max(200);
const note = z.string().max(2000);
const matchId = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const count = z.number().int().nonnegative().safe();
const points = z.number().finite();
const rank = z.union([count.positive(), z.string().regex(/^[1-9]\d*(?:[-–][1-9]\d*)?$/)])
  .refine(value => {
    const [first, last] = String(value).split(/[-–]/).map(Number);
    return Number.isSafeInteger(first) && (last === undefined || (Number.isSafeInteger(last) && last >= first));
  }, "排名区间无效");

const participant = z.object({
  character: characterId,
  name: label.optional(),
});
const matchParticipant = participant.extend({
  score: count,
  normalVotes: count.optional(),
  loveVotes: count.optional(),
  outcome: z.enum(["winner", "eliminated", "loser"]),
}).strict();

const matchSchema = z.object({
  id: matchId,
  title: label,
  participants: z.tuple([matchParticipant, matchParticipant]),
  loveVoteWeight: points.nonnegative().optional(),
  note: note.optional(),
}).strict().superRefine((match, ctx) => {
  if (match.participants[0].character === match.participants[1].character)
    ctx.addIssue({ code: "custom", message: "一场比赛必须有两名不同角色。" });
  if (match.participants.filter(row => row.outcome === "winner").length !== 1)
    ctx.addIssue({ code: "custom", message: "必须明确指定一名胜者。" });
});

const matchBlockSchema = z.object({ matches: z.array(matchSchema).min(1) }).strict();

const bracketSchema = z.object({
  title: label.optional(),
  rounds: z.object({
    round_of_16: z.array(matchId).length(8),
    quarterfinal: z.array(matchId).length(4),
    semifinal: z.array(matchId).length(2),
    final: z.array(matchId).length(1),
    third_place: z.array(matchId).length(1).optional(),
  }).strict(),
}).strict();

const baseRow = participant.extend({
  rank: rank.optional(),
  outcome: label.optional(),
  note: note.optional(),
});
const matchTableRow = baseRow.extend({ votes: count.optional() }).strict();
const swissTableRow = baseRow.extend({
  wins: count,
  losses: count,
  pts: points,
  sdo: points.optional(),
  sao: points.optional(),
}).strict();

const matchTableColumn = z.enum(["rank", "character", "works", "votes", "outcome", "note"]);
const swissTableColumn = z.enum(["rank", "character", "works", "record", "pts", "sdo", "sao", "outcome", "note"]);
const matchTableSchema = z.object({
  title: label.optional(),
  columns: z.array(matchTableColumn).min(1).max(matchTableColumn.options.length),
  participants: z.array(matchTableRow).min(1).max(MAX_COMPETITION_CHARACTERS),
}).strict();
const swissTableSchema = z.object({
  title: label.optional(),
  columns: z.array(swissTableColumn).min(1).max(swissTableColumn.options.length),
  participants: z.array(swissTableRow).min(1).max(MAX_COMPETITION_CHARACTERS),
}).strict();

export type HistoricalMatch = z.infer<typeof matchSchema>;
export type HistoricalBracket = z.infer<typeof bracketSchema>;
export type HistoricalMatchTable = z.infer<typeof matchTableSchema>;
export type HistoricalSwissTable = z.infer<typeof swissTableSchema>;
export type CompetitionCharacter = {
  id: string;
  name: string;
  imageUrl: string | null;
  works: string[];
};
export type CompetitionCharacters = Record<string, CompetitionCharacter>;

type CompetitionBlockData =
  | { kind: "match"; data: HistoricalMatch[] }
  | { kind: "bracket"; data: HistoricalBracket }
  | { kind: "match-table"; data: HistoricalMatchTable }
  | { kind: "swiss-table"; data: HistoricalSwissTable };
type CompetitionBlock = { line: number; offset: number; error?: string; value?: CompetitionBlockData };

function parseBlock(kind: CompetitionLanguage, content: string): CompetitionBlockData {
  if (content.length > 256_000) throw new Error("代码块过长。");
  const doc = parseDocument(content);
  if (doc.errors.length || doc.warnings.length) throw new Error(doc.errors[0]?.message ?? doc.warnings[0]?.message);
  const input: unknown = doc.toJS({ maxAliasCount: 0 });
  switch (kind) {
    case "match": return {
      kind,
      data: typeof input === "object" && input !== null && "matches" in input
        ? matchBlockSchema.parse(input).matches
        : [matchSchema.parse(input)],
    };
    case "bracket": return { kind, data: bracketSchema.parse(input) };
    case "match-table": return { kind, data: matchTableSchema.parse(input) };
    case "swiss-table": return { kind, data: swissTableSchema.parse(input) };
  }
}

function validateTable(table: HistoricalMatchTable | HistoricalSwissTable) {
  if (!table.columns.includes("character")) return "必须显示角色列。";
  if (new Set(table.columns).size !== table.columns.length) return "展示列不能重复。";
  if (new Set(table.participants.map(row => row.character)).size !== table.participants.length) return "同一场比赛中不能重复引用角色。";
  if (table.columns.includes("rank") && table.participants.some(row => row.rank === undefined)) return "显示排名列时，每名参赛者都需要填写排名。";
  if (table.columns.some(column => column === "votes") && table.participants.some(row => !("votes" in row) || row.votes === undefined))
    return "显示票数列时，每名参赛者都需要填写票数。";
  return undefined;
}

function validateBracket(bracket: HistoricalBracket, matches: Map<string, HistoricalMatch>) {
  const ids = Object.values(bracket.rounds).flat();
  if (new Set(ids).size !== ids.length) return "对阵图中不能重复引用比赛。";
  const missing = ids.find(id => !matches.has(id));
  if (missing) return `找不到有效的比赛：${missing}`;
  const rounds = [bracket.rounds.round_of_16, bracket.rounds.quarterfinal, bracket.rounds.semifinal, bracket.rounds.final];
  const winner = (id: string) => matches.get(id)!.participants.find(row => row.outcome === "winner")!.character;
  const loser = (id: string) => matches.get(id)!.participants.find(row => row.outcome !== "winner")!.character;
  const contains = (id: string, left: string, right: string) => {
    const participants = matches.get(id)!.participants.map(row => row.character);
    return left !== right && participants.includes(left) && participants.includes(right);
  };
  for (let round = 1; round < rounds.length; round++) {
    for (const [slot, id] of rounds[round].entries()) {
      if (!contains(id, winner(rounds[round - 1][slot * 2]), winner(rounds[round - 1][slot * 2 + 1])))
        return `比赛 ${id} 的参赛者与上一轮晋级结果不一致。`;
    }
  }
  if (bracket.rounds.third_place && !contains(bracket.rounds.third_place[0], loser(bracket.rounds.semifinal[0]), loser(bracket.rounds.semifinal[1])))
    return "季军赛参赛者与半决赛结果不一致。";
  const initialParticipants = bracket.rounds.round_of_16.flatMap(id => matches.get(id)!.participants.map(row => row.character));
  if (new Set(initialParticipants).size !== 16) return "16 强参赛者必须互不重复。";
  return undefined;
}

type MarkdownNode = {
  type: string;
  lang?: string | null;
  value?: string;
  position?: { start: { line: number; offset?: number } };
  children?: MarkdownNode[];
};

export function parseCompetitionMarkup(source: string) {
  const blocks = new Map<number, CompetitionBlock>();
  const matches = new Map<string, HistoricalMatch>();
  const characterIds = new Set<string>();
  if (!competitionLanguages.some(language => source.includes(language))) return { blocks, matches, characterIds: [] as string[] };
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source) as MarkdownNode;
  function visit(node: MarkdownNode) {
    if (node.type === "code" && competitionLanguages.includes(node.lang as CompetitionLanguage) && node.position?.start.offset !== undefined) {
      const block: CompetitionBlock = { line: node.position.start.line, offset: node.position.start.offset };
      try {
        block.value = parseBlock(node.lang as CompetitionLanguage, node.value ?? "");
        if (block.value.kind === "match-table" || block.value.kind === "swiss-table")
          block.error = validateTable(block.value.data);
      } catch (error) {
        block.error = error instanceof z.ZodError
          ? error.issues.map(issue => `${issue.path.join(".") || "数据"}: ${issue.message}`).join("；")
          : error instanceof Error ? error.message : "代码块格式无效。";
      }
      blocks.set(block.offset, block);
    }
    node.children?.forEach(visit);
  }
  visit(tree);

  const definitions = new Map<string, CompetitionBlock[]>();
  for (const block of blocks.values()) {
    if (!block.error && block.value?.kind === "match") {
      for (const { id } of block.value.data) {
        const entries = definitions.get(id) ?? [];
        entries.push(block);
        definitions.set(id, entries);
      }
    }
  }
  for (const [id, entries] of definitions) {
    if (entries.length > 1) {
      for (const entry of entries) entry.error = `比赛 ID 重复：${id}`;
    }
  }
  for (const block of blocks.values()) {
    if (block.error || block.value?.kind !== "match") continue;
    for (const match of block.value.data) matches.set(match.id, match);
  }
  for (const block of blocks.values()) {
    if (block.error || !block.value) continue;
    if (block.value.kind === "bracket") block.error = validateBracket(block.value.data, matches);
    else if (block.value.kind === "match") {
      for (const match of block.value.data)
        for (const row of match.participants) characterIds.add(row.character);
    } else for (const row of block.value.data.participants) characterIds.add(row.character);
  }
  if (characterIds.size > MAX_COMPETITION_CHARACTERS) {
    for (const block of blocks.values()) block.error ??= "页面引用的角色数量超出限制。";
    return { blocks, matches, characterIds: [] as string[] };
  }
  return { blocks, matches, characterIds: [...characterIds] };
}

export type CompetitionMarkup = ReturnType<typeof parseCompetitionMarkup>;
