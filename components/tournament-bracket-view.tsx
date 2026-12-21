import { VoteImage } from "@/components/vote-image";
import { CharacterName } from "@/components/character-name";
import { Flag, Trophy, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  TournamentMatchTooltip,
  type TournamentMatchTooltipData,
  type TournamentMatchTooltipParticipant,
} from "@/components/tournament-match-tooltip";
import { TournamentBracketScroll } from "@/components/tournament-bracket-scroll";

const MATCH_COLUMN_WIDTH = 232;
const ROUND_COLUMNS = [
  { round: "round_of_16", title: "16 强", count: 8, span: 1 },
  { round: "quarterfinal", title: "8 强", count: 4, span: 2 },
  { round: "semifinal", title: "半决赛", count: 2, span: 4 },
] as const;

export type BracketViewMatch = {
  round: string;
  slot: number;
  left: TournamentMatchTooltipParticipant | null;
  right: TournamentMatchTooltipParticipant | null;
  resultVisible: boolean;
  tooltip: TournamentMatchTooltipData | null;
};

function matchByRoundSlot(matches: BracketViewMatch[]) {
  return new Map(matches.map(match => [`${match.round}:${match.slot}`, match]));
}

function championFromFinal(match: BracketViewMatch | null) {
  if (!match?.resultVisible) return null;
  return [match.left, match.right].find(participant => participant?.isWinner) ?? null;
}

function ParticipantRow({
  participant,
  resultVisible,
}: {
  participant: TournamentMatchTooltipParticipant | null;
  resultVisible: boolean;
}) {
  const imageUrl = participant?.imageUrl;

  return (
    <div
      className={cn(
        "relative flex h-8 min-w-0 items-center overflow-hidden px-2",
        participant?.isWinner && resultVisible
          ? "bg-[#F7FEF5]"
          : "bg-transparent",
      )}
    >
      {imageUrl && participant ? (
        <VoteImage maxWidth={256} sizes="64px"
          src={imageUrl}
          alt=""
          className={cn(
            "pointer-events-none absolute inset-y-0 left-0 h-full w-16 object-cover object-center",
            resultVisible && !participant.isWinner
              ? "opacity-60 grayscale"
              : "opacity-70",
          )}
          style={{
            maskImage: "linear-gradient(to right, black 0%, black 36%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, black 0%, black 36%, transparent 100%)",
          }}
          aria-hidden="true"
        />
      ) : (
        <UserRound
          className="pointer-events-none absolute left-2 size-3.5 text-[#B9854C]/70"
          aria-hidden="true"
        />
      )}
      <span
        className={cn(
          "relative z-[1] min-w-0 flex-1 truncate pl-5 pr-2 text-right text-[13px] leading-4 text-[#3F2418]",
          participant?.isWinner && resultVisible ? "font-bold" : "font-medium",
          !participant && "text-muted-foreground",
        )}
        title={participant?.name}
      >
        {participant?.name ?? "待定"}
      </span>
      {participant && resultVisible && participant.score !== null ? (
        <span
          className={cn(
            "relative z-[1] -mr-px flex h-7 min-w-7 shrink-0 items-center justify-center rounded-[3px] border border-[#D2D2D2] bg-[#ECECEC] px-1 text-center text-xs font-bold tabular-nums text-[#2F2F2F]",
            participant.isWinner &&
              "border-[#2F7540] bg-[#3C8B4F] text-white",
          )}
          aria-label={`${participant.score} 票`}
        >
          {participant.score}
        </span>
      ) : null}
    </div>
  );
}

function MatchNode({ match }: { match: BracketViewMatch | null }) {
  const content = (
    <div
      className={cn(
        "overflow-hidden rounded-[3px] border bg-white/90 shadow-sm transition-colors",
        match
          ? "border-[#DCC89D]"
          : "border-dashed border-[#DCC89D]/80 bg-white/55",
        match?.tooltip && "hover:border-[#B9854C] hover:bg-white",
        match?.tooltip?.status === "voting" && "bracket-live-match-cell",
      )}
    >
      <ParticipantRow
        participant={match?.left ?? null}
        resultVisible={match?.resultVisible ?? false}
      />
      <div className="border-t border-[#E8DCC3]" />
      <ParticipantRow
        participant={match?.right ?? null}
        resultVisible={match?.resultVisible ?? false}
      />
    </div>
  );

  return match?.tooltip ? (
    <TournamentMatchTooltip data={match.tooltip} inBracket>
      {content}
    </TournamentMatchTooltip>
  ) : content;
}

function StageHeader({
  title,
  column,
  round,
}: {
  title: string;
  column: number;
  round: string;
}) {
  const markerClass = "pointer-events-none absolute top-1/2 size-[15px] -translate-y-1/2 text-[#82522E]";

  return (
    <h3
      className="relative flex snap-start items-center justify-center text-[15px] font-semibold leading-5 text-[#4A2B1B]"
      style={{ gridColumn: column, gridRow: 1 }}
      data-bracket-round={round}
    >
      <span className="relative whitespace-nowrap bg-[#FFF8E8] px-2">
        {round === "round_of_16" && (
          <Flag className={cn(markerClass, "right-full")} strokeWidth={1.65} aria-hidden="true" />
        )}
        {title}
        {round === "final" && (
          <Trophy className={cn(markerClass, "left-full")} strokeWidth={1.65} aria-hidden="true" />
        )}
      </span>
    </h3>
  );
}

function RoundNodes({
  round,
  count,
  span,
  column,
  matches,
}: {
  round: string;
  count: number;
  span: number;
  column: number;
  matches: Map<string, BracketViewMatch>;
}) {
  return Array.from({ length: count }, (_, index) => {
    const slot = index + 1;
    const row = 2 + index * span;
    return (
      <div
        key={`${round}:${slot}`}
        className="min-w-0 self-center"
        style={{ gridColumn: column, gridRow: `${row} / span ${span}` }}
      >
        <MatchNode match={matches.get(`${round}:${slot}`) ?? null} />
      </div>
    );
  });
}

function MergeConnector({
  column,
  startRow,
  span,
}: {
  column: number;
  startRow: number;
  span: number;
}) {
  return (
    <div
      className="relative min-w-0"
      style={{ gridColumn: column, gridRow: `${startRow} / span ${span}` }}
      aria-hidden="true"
    >
      <span className="absolute left-0 right-1/2 top-1/4 border-t-2 border-[#D5B77A]/80" />
      <span
        className="absolute left-1/2 top-1/4 border-l-2 border-[#D5B77A]/80"
        style={{ bottom: "calc(50% + 16px)" }}
      />
      <span
        className="absolute left-1/2 right-0 border-t-2 border-[#D5B77A]/80"
        style={{ top: "calc(50% - 16px)" }}
      />

      <span className="absolute left-0 right-1/2 top-3/4 border-t-2 border-[#D5B77A]/80" />
      <span
        className="absolute bottom-1/4 left-1/2 border-l-2 border-[#D5B77A]/80"
        style={{ top: "calc(50% + 16px)" }}
      />
      <span
        className="absolute left-1/2 right-0 border-t-2 border-[#D5B77A]/80"
        style={{ top: "calc(50% + 16px)" }}
      />
    </div>
  );
}

function ChampionCard({ champion }: { champion: TournamentMatchTooltipParticipant }) {
  const imageUrl = champion.imageUrl;

  return (
    <div className="mb-3 rounded-2xl border-2 border-[#F0C45C] bg-[#FFF4D8] p-2 text-center shadow-sm">
      <div className="mb-1 flex items-center justify-center gap-2 text-[11px] font-bold text-[#B9854C]">
        <Trophy className="size-3.5" aria-hidden="true" />
        冠军
      </div>
      <div className="flex min-w-0 items-center justify-center gap-2">
        <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[calc(1rem-2px)] border-2 border-[#F0C45C] bg-white">
          {imageUrl ? (
            <VoteImage maxWidth={128} sizes="36px"
              src={imageUrl}
              alt={`${champion.name} 图片`}
              className="size-full object-cover"
            />
          ) : (
            <Trophy className="size-4 text-[#B9854C]" aria-hidden="true" />
          )}
        </div>
        <span className="min-w-0 truncate text-sm font-bold text-[#3F2418]" title={champion.name}>
          <CharacterName name={champion.name} characterId={champion.characterId} />
        </span>
      </div>
    </div>
  );
}

function FinalColumn({
  finalMatch,
  thirdPlaceMatch,
  champion,
  showThirdPlace,
}: {
  finalMatch: BracketViewMatch | null;
  thirdPlaceMatch: BracketViewMatch | null;
  champion: TournamentMatchTooltipParticipant | null;
  showThirdPlace: boolean;
}) {
  return (
    <div
      className="grid min-w-0 grid-rows-[1fr_auto_1fr]"
      style={{ gridColumn: 7, gridRow: "2 / span 8" }}
    >
      <div className="flex min-h-0 flex-col justify-end">
        {champion ? <ChampionCard champion={champion} /> : null}
      </div>
      <MatchNode match={finalMatch} />
      <div className="flex min-h-0 flex-col justify-start pt-6">
        {showThirdPlace ? <>
          <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold leading-4 text-[#82522E]">
            <span aria-hidden="true" className="h-2.5 w-0.5 shrink-0 bg-current" />
            季军赛
          </h4>
          <MatchNode match={thirdPlaceMatch} />
        </> : null}
      </div>
    </div>
  );
}

export function TournamentBracketView({
  title,
  matches: viewMatches,
  votingMatches = [],
  loading = false,
  actions,
  showThirdPlace = true,
}: {
  title?: string;
  matches: BracketViewMatch[];
  votingMatches?: Array<{ round: string; startsAt: string | null; endsAt: string | null }>;
  loading?: boolean;
  actions?: ReactNode;
  showThirdPlace?: boolean;
}) {
  const matches = matchByRoundSlot(viewMatches);
  const finalMatch = matches.get("final:1") ?? null;
  const thirdPlaceMatch = matches.get("third_place:1") ?? null;
  const champion = championFromFinal(finalMatch);

  return (
    <section
      className="w-full min-w-0 max-w-full overflow-hidden rounded-3xl border border-[#EED8AA]/70 bg-[#FFF8E8] p-3 shadow-sm sm:p-4"
      data-bracket-share-root={actions ? true : undefined}
      role={loading ? "status" : undefined}
      aria-busy={loading || undefined}
    >
      {title || actions ? <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="min-w-0 truncate text-xl font-bold leading-7 text-[#4A2B1B] sm:text-2xl">
          {title}
        </h2>
        <div className="shrink-0">
          {actions}
        </div>
      </div> : null}

      <div
        className="w-full min-w-0 overflow-hidden rounded-2xl border border-[#EED8AA]/60 bg-[#FFF8E8]"
        data-bracket-share-frame
      >
        <TournamentBracketScroll votingMatches={votingMatches}>
          <div
            className="grid w-max max-w-none gap-x-0 gap-y-2 p-3 sm:p-4"
            data-bracket-share-grid
            style={{
              gridTemplateColumns: `repeat(${ROUND_COLUMNS.length}, var(--bracket-match-column-width, ${MATCH_COLUMN_WIDTH}px) 28px) var(--bracket-match-column-width, ${MATCH_COLUMN_WIDTH}px)`,
              gridTemplateRows: "30px repeat(8, 64px)",
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none col-span-full row-start-1 h-px self-center bg-[#DFCDA9]"
              style={{ marginInline: `var(--bracket-header-inset, ${MATCH_COLUMN_WIDTH / 2}px)` }}
            />
            {ROUND_COLUMNS.map((round, index) => {
              const column = index * 2 + 1;
              return (
                <StageHeader key={round.round} title={round.title} column={column} round={round.round} />
              );
            })}
            <StageHeader title="决赛" column={7} round="final" />

            {ROUND_COLUMNS.map((round, index) => (
              <RoundNodes
                key={round.round}
                round={round.round}
                count={round.count}
                span={round.span}
                column={index * 2 + 1}
                matches={matches}
              />
            ))}

            {Array.from({ length: 4 }, (_, index) => (
              <MergeConnector
                key={`ro16:${index}`}
                column={2}
                startRow={2 + index * 2}
                span={2}
              />
            ))}
            {Array.from({ length: 2 }, (_, index) => (
              <MergeConnector
                key={`quarterfinal:${index}`}
                column={4}
                startRow={2 + index * 4}
                span={4}
              />
            ))}
            <MergeConnector column={6} startRow={2} span={8} />

            <FinalColumn
              finalMatch={finalMatch}
              thirdPlaceMatch={thirdPlaceMatch}
              champion={champion}
              showThirdPlace={showThirdPlace}
            />
          </div>
        </TournamentBracketScroll>
      </div>
    </section>
  );
}
