import { VoteImage } from "@/components/vote-image";
import { CharacterName } from "@/components/character-name";
import { HeadToHead } from "@/components/match-duel";
import { TournamentBracketView, type BracketViewMatch } from "@/components/tournament-bracket-view";
import { TournamentMatchTooltip, type TournamentMatchTooltipData } from "@/components/tournament-match-tooltip";
import { UserRound } from "lucide-react";
import type { CompetitionCharacters, HistoricalBracket, HistoricalMatch, HistoricalMatchTable, HistoricalSwissTable } from "@/lib/markdown-competition";
import { cn } from "@/lib/utils";

function toMatchPresentation(match: HistoricalMatch, characters: CompetitionCharacters) {
  const [left, right] = match.participants.map(row => {
    const character = characters[row.character];
    return {
      name: row.name ?? character.name,
      characterId: character.id,
      imageUrl: character.imageUrl,
      score: row.score,
      normalScore: row.normalVotes ?? null,
      loveScore: null,
      loveVoteCount: row.loveVotes ?? null,
      isWinner: row.outcome === "winner",
    };
  });
  return {
    contestTitle: match.title,
    status: "published",
    scheduledStartsAt: null,
    scheduledEndsAt: null,
    resultVisible: true,
    breakdownVisible: match.participants.some(row => row.normalVotes !== undefined || row.loveVotes !== undefined),
    loveVoteWeight: match.loveVoteWeight ?? null,
    tiebreakExplanation: match.note ?? null,
    left,
    right,
  } satisfies TournamentMatchTooltipData;
}

function HistoricalMatchControl({ match, characters }: { match: HistoricalMatch; characters: CompetitionCharacters }) {
  const data = toMatchPresentation(match, characters);
  return (
    <div className="min-w-0" data-historical-match-id={match.id}>
      <TournamentMatchTooltip data={data}>
        <div className="overflow-hidden rounded-2xl border border-[#DCC69F] bg-[#FFFCF4]/90 shadow-sm transition hover:border-orange-300">
          <HeadToHead participants={[data.left, data.right]} linkNames />
          <div className="bg-[#FAEED4] px-3 py-1 text-xs font-medium text-[#5A3826]">{match.title}</div>
        </div>
      </TournamentMatchTooltip>
    </div>
  );
}

export function HistoricalMatchList({ matches, characters }: {
  matches: HistoricalMatch[];
  characters: CompetitionCharacters;
}) {
  return (
    <div
      className={cn("historical-competition grid min-w-0 grid-cols-1 gap-3", matches.length > 1 && "sm:grid-cols-2")}
      data-historical-match-list
    >
      {matches.map(match => (
        <HistoricalMatchControl key={match.id} match={match} characters={characters} />
      ))}
    </div>
  );
}

export function HistoricalBracketControl({ bracket, matches, characters }: {
  bracket: HistoricalBracket;
  matches: Map<string, HistoricalMatch>;
  characters: CompetitionCharacters;
}) {
  const viewMatches: BracketViewMatch[] = Object.entries(bracket.rounds).flatMap(([round, ids]) =>
    ids.map((id, index) => {
      const data = toMatchPresentation(matches.get(id)!, characters);
      return { round, slot: index + 1, left: data.left, right: data.right, resultVisible: true, tooltip: data };
    }),
  );
  return <div className="historical-competition">
    <TournamentBracketView title={bracket.title} matches={viewMatches} showThirdPlace={Boolean(bracket.rounds.third_place)} />
  </div>;
}

type HistoricalTable = HistoricalMatchTable | HistoricalSwissTable;
type TableRow = HistoricalTable["participants"][number];
type TableColumn = Exclude<HistoricalTable["columns"][number], "works">;

const columnLabels: Record<TableColumn, string> = {
  rank: "排名", character: "角色", votes: "票数", outcome: "结果",
  note: "备注", record: "胜–负", pts: "Pts", sdo: "SDO", sao: "SAO",
};

function outcomeClass(outcome: string) {
  if (outcome.includes("淘汰")) return "bg-[#FBE4E3] text-[#A64545]";
  if (outcome.includes("外卡")) return "bg-[#E3EDF8] text-[#3F6B94]";
  if (outcome.includes("晋级")) return "bg-[#E7F2DE] text-[#376B4A]";
  return "bg-[#F2E8D5] text-[#7A6040]";
}

function TableCell({ row, column, character, showWorks }: {
  row: TableRow;
  column: TableColumn;
  character: CompetitionCharacters[string];
  showWorks: boolean;
}) {
  switch (column) {
    case "character":
      return (
        <div className="flex min-w-40 items-center gap-2">
          <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F7EAD0]">
            {character.imageUrl
              ? <VoteImage maxWidth={128} sizes="36px" src={character.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
              : <UserRound className="size-4 text-[#B9854C]" aria-hidden="true" />}
          </div>
          <div className="w-0 min-w-0 flex-1">
            <CharacterName name={row.name ?? character.name} characterId={character.id} className="block text-sm font-semibold leading-snug" />
            {showWorks && character.works.length > 0 ? (
              <span className="block truncate text-xs leading-tight text-muted-foreground">
                {character.works.join("、")}
              </span>
            ) : null}
          </div>
        </div>
      );
    case "record": return "wins" in row ? `${row.wins}–${row.losses}` : "—";
    case "pts":
    case "sdo":
    case "sao": return "pts" in row ? row[column]?.toFixed(3) ?? "—" : "—";
    case "outcome": return row.outcome
      ? <span className={cn("whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium",
        outcomeClass(row.outcome))}>{row.outcome}</span>
      : "—";
    default: return column in row ? (row[column as keyof typeof row] ?? "—") : "—";
  }
}

export function HistoricalCompetitionTable({ table, characters }: { table: HistoricalTable; characters: CompetitionCharacters }) {
  const showWorks = table.columns.includes("works");
  const columns = table.columns.filter(column => column !== "works");
  return (
    <section className="historical-competition min-w-0 overflow-hidden rounded-xl border border-[#E8DCC3] bg-card text-sm">
      {table.title ? <div className="border-b bg-[#FAEED4] px-3 py-2 font-semibold">{table.title}</div> : null}
      <div className="max-h-[32rem] overflow-auto" role="region" aria-label={table.title ?? "比赛结果"} tabIndex={0}>
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#FAEED4] text-xs text-[#7A6040]">
            <tr>{columns.map(column => <th scope="col" key={column} className={cn("whitespace-nowrap border-b border-[#E8DCC3] px-3 py-2 font-semibold", column === "character" && "w-full", column === "note" && "min-w-32", ["rank", "votes", "record", "pts", "sdo", "sao"].includes(column) && "text-center")}>{columnLabels[column]}</th>)}</tr>
          </thead>
          <tbody>
            {table.participants.map(row => (
              <tr key={row.character} className="border-b border-[#E8DCC3]/80 last:border-0 hover:bg-[#FFF4D8]/50">
                {columns.map(column => <td key={column} className={cn("px-3 py-1.5 align-middle", column === "note" && "min-w-32", ["rank", "votes", "record", "pts", "sdo", "sao"].includes(column) && "whitespace-nowrap text-center tabular-nums")}>
                  <TableCell row={row} column={column} character={characters[row.character]} showWorks={showWorks} />
                </td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
