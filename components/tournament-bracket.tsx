import { getPublicImageUrl } from "@/lib/image/image-url";
import type {
  TournamentBracketData,
  TournamentBracketMatch,
  TournamentBracketParticipant,
} from "@/lib/tournament-bracket";
import type { TournamentMatchTooltipParticipant } from "@/components/tournament-match-tooltip";
import { MascotEmptyState } from "@/components/mascot";
import { TournamentBracketShareButton } from "@/components/tournament-bracket-share-button";
import { TournamentBracketView, type BracketViewMatch } from "@/components/tournament-bracket-view";
import { contestVoteHref } from "@/lib/vote-entry";

function toBracketParticipant(participant: TournamentBracketParticipant | null): TournamentMatchTooltipParticipant | null {
  return participant ? {
    name: participant.name,
    characterId: participant.characterId,
    imageUrl: getPublicImageUrl(participant.imagePath),
    score: participant.score,
    normalScore: participant.normalScore,
    loveScore: participant.loveScore,
    loveVoteCount: participant.loveVoteCount,
    isWinner: participant.isWinner,
  } : null;
}

function toBracketViewMatch(match: TournamentBracketMatch): BracketViewMatch {
  const left = toBracketParticipant(match.left);
  const right = toBracketParticipant(match.right);
  const contest = match.contest;
  return {
    round: match.round,
    slot: match.slot,
    left,
    right,
    resultVisible: match.resultVisible,
    tooltip: contest ? {
      contestId: contest.id,
      voteHref: contestVoteHref(contest.id, contest.group_id),
      contestTitle: contest.title,
      status: contest.status,
      scheduledStartsAt: match.scheduledStartsAt,
      scheduledEndsAt: match.scheduledEndsAt,
      resultVisible: match.resultVisible,
      breakdownVisible: match.breakdownVisible,
      loveVoteWeight: match.loveVoteWeight,
      tiebreakExplanation: match.tiebreakExplanation,
      left,
      right,
    } : null,
  };
}

export function TournamentBracket({
  bracket,
  loading = false,
}: {
  bracket: TournamentBracketData;
  loading?: boolean;
}) {
  if (bracket.rounds.length === 0) {
    return (
      <MascotEmptyState
        kind="bracketNotReady"
        className="rounded-3xl"
        title={`${bracket.tournament.name} 的赛程图还没准备好`}
      >
        等待赛事抽签或上一轮结果生成后，对阵图会显示在这里。
      </MascotEmptyState>
    );
  }

  const votingMatches = loading ? [] : bracket.rounds.flatMap((round) =>
    round.matches.flatMap(({ contest }) => contest?.status === "voting" ? [{
      round: round.key,
      startsAt: contest.voting_starts_at,
      endsAt: contest.voting_ends_at,
    }] : []),
  );

  return <TournamentBracketView
    title={bracket.tournament.name}
    matches={bracket.rounds.flatMap(round => round.matches.map(toBracketViewMatch))}
    votingMatches={votingMatches}
    loading={loading}
    actions={loading ? null : <TournamentBracketShareButton bracket={bracket} />}
  />;
}

// Reuse the fixed bracket geometry so streaming it in does not move the
// activity list below it, including the responsive group-page scaling.
export function TournamentBracketSkeleton() {
  return <TournamentBracket loading bracket={{
    tournament: { id: "loading", name: "正在加载对阵图…", status: "active", created_at: "", updated_at: "" },
    groupId: null,
    rounds: [{ key: "round_of_16", label: "16 强", matches: [] }],
    hasVotingMatch: false,
    visibilityVersion: "",
  }} />;
}
