import { VoteImage } from "@/components/vote-image";
import { CharacterName } from "@/components/character-name";
import { ImageIcon } from "lucide-react";
import type { TournamentMatchTooltipParticipant } from "@/components/tournament-match-tooltip";
import { cn } from "@/lib/utils";

export function ParticipantImage({
  participant,
  compact = false,
  className,
}: {
  participant: TournamentMatchTooltipParticipant;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "shrink-0 overflow-hidden rounded border border-black/10 bg-muted",
        compact ? "size-6" : "size-7 sm:size-8",
        className,
      )}
    >
      {participant.imageUrl ? (
        <VoteImage maxWidth={128} sizes="32px"
          src={participant.imageUrl}
          alt=""
          className="size-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="butter-placeholder flex size-full items-center justify-center">
          <ImageIcon className="size-3" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

export function Score({
  participant,
  highlightWinner = true,
}: {
  participant: TournamentMatchTooltipParticipant;
  highlightWinner?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-6 items-center justify-center rounded-full px-1 py-0.5 text-[11px] font-bold tabular-nums",
        highlightWinner && participant.isWinner
          ? "bg-[#376B4A] text-white"
          : "bg-black/5 text-[#3F2418]",
      )}
    >
      {participant.score}
    </span>
  );
}

export function HeadToHead({ participants, linkNames }: { participants: TournamentMatchTooltipParticipant[]; linkNames: boolean }) {
  const [left, right] = participants;
  if (!left || !right) return null;
  const scoresVisible = left.score !== null && right.score !== null;
  return (
    <div className="grid min-h-16 grid-cols-1 gap-1 px-2.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 sm:justify-end sm:text-right">
        <CharacterName name={left.name} characterId={linkNames ? left.characterId : null} className="min-w-0 flex-1 break-words text-xs font-semibold sm:flex-initial" />
        <ParticipantImage participant={left} className="order-first sm:order-none" />
        {scoresVisible ? (
          <span className="shrink-0 sm:hidden">
            <Score participant={left} />
          </span>
        ) : null}
      </div>
      {scoresVisible ? (
        <div className="hidden items-center gap-1.5 font-bold sm:flex">
          <Score participant={left} />
          <Score participant={right} />
        </div>
      ) : (
        <span className="hidden w-9 sm:block" aria-hidden="true" />
      )}
      <div className="flex min-w-0 items-center gap-1.5">
        <ParticipantImage participant={right} />
        <CharacterName name={right.name} characterId={linkNames ? right.characterId : null} className="min-w-0 flex-1 break-words text-xs font-semibold sm:flex-initial" />
        {scoresVisible ? (
          <span className="shrink-0 sm:hidden">
            <Score participant={right} />
          </span>
        ) : null}
      </div>
    </div>
  );
}
