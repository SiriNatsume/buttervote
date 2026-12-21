import Link from "next/link";
import { HeadToHead } from "@/components/match-duel";
import { TournamentMatchTooltip } from "@/components/tournament-match-tooltip";
import type { ContestHistoryItem } from "@/lib/character-history";
import { formatContestOrdinal } from "@/lib/contest-rank-styles";
import { formatDate } from "@/lib/time";

export function CharacterContestHistoryCard({ poll }: { poll: ContestHistoryItem }) {
  const href = `/contests/${poll.id}/results`;
  const { left, right } = poll.tooltip;
  const content = (
    <div className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[#DCC69F] bg-[#FFFCF4]/90 shadow-sm transition hover:border-orange-300">
      {left && right ? (
        <div className="flex flex-1 items-center">
          <div className="w-full min-w-0">
            <HeadToHead participants={[left, right]} linkNames />
          </div>
        </div>
      ) : (
        <div className="flex min-h-16 flex-1 flex-col justify-center gap-1 px-4 py-2.5">
          {poll.candidates.map(candidate => (
            <div key={candidate.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 tabular-nums">
              {poll.candidates.length > 1 && <span className="min-w-0 break-words text-xs font-medium">{candidate.name}</span>}
              <span className="font-semibold text-primary">
                <span className="text-xl">{formatContestOrdinal(candidate.rank)}</span>
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">/ {poll.participantCount}</span>
              </span>
              <span className="font-semibold"><span className="text-xl">{candidate.score}</span> <span className="text-xs text-muted-foreground">分</span></span>
            </div>
          ))}
        </div>
      )}
      <div className="flex min-h-8 items-center justify-between gap-2 bg-[#FAEED4] px-3 py-1.5 text-[#5A3826]">
        <Link href={href} prefetch={false} className="pointer-events-auto min-w-0 break-words text-xs font-medium underline-offset-2 hover:underline">{poll.title}</Link>
        <time dateTime={poll.date} className="shrink-0 text-[10px] text-[#7A5B37]">{formatDate(poll.date)}</time>
      </div>
    </div>
  );
  return <TournamentMatchTooltip data={poll.tooltip}>{content}</TournamentMatchTooltip>;
}
