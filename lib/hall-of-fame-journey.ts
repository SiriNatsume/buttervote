import { formatContestOrdinal } from "@/lib/contest-rank-styles";
import type { ContestHistoryItem } from "@/lib/character-history";
import type { HallOfFameJourneyRow, TournamentStage } from "@/lib/types";

type JourneyContest = Pick<ContestHistoryItem, "title" | "candidates" | "opponent" | "participantCount"> & {
  stage?: Pick<TournamentStage, "kind" | "metadata">;
};

function stageLabel(poll: JourneyContest) {
  const stage = poll.stage;
  if (!stage) return poll.title;
  const metadata = stage.metadata && typeof stage.metadata === "object" && !Array.isArray(stage.metadata) ? stage.metadata : {};
  const group = typeof metadata.preliminaryGroup === "string" ? ` ${metadata.preliminaryGroup} 组` : "";
  switch (stage.kind) {
    case "screening": return "海选赛";
    case "preliminary": return `预选赛${group}`;
    case "tiebreaker": return `加赛${group}`;
    case "knockout": {
      const rounds: Record<string, string> = { round_of_16: "16 强", quarterfinal: "8 强", semifinal: "半决赛", final: "冠军赛", third_place: "季军赛" };
      return typeof metadata.round === "string" ? rounds[metadata.round] ?? poll.title : poll.title;
    }
    default: return poll.title;
  }
}

export function formatChampionJourney(history: JourneyContest[]): HallOfFameJourneyRow[] {
  return history.flatMap(poll => poll.candidates.map(candidate => ({
    stage: stageLabel(poll),
    opponent: poll.opponent?.name ?? "",
    opponentCharacterId: poll.opponent?.characterId ?? null,
    score: poll.opponent
      ? `${candidate.score} : ${poll.opponent.score}`
      : `${candidate.score} 分 · ${formatContestOrdinal(candidate.rank)}/${poll.participantCount}`,
  })));
}
