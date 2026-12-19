"use client";

import { VoteImage } from "@/components/vote-image";
import { CharacterName } from "@/components/character-name";
import { useCurrentTime } from "@/components/use-current-time";
import Link from "next/link";
import {
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Heart, UserRound } from "lucide-react";
import { formatDateTime } from "@/lib/time";
import {
  contestRankStyles,
  defaultContestRankBadgeStyle,
  formatContestOrdinal,
} from "@/lib/contest-rank-styles";
import type { ContestStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { actionStyles } from "@/lib/action-styles";

export type TournamentMatchTooltipParticipant = {
  name: string;
  characterId?: string | null;
  imageUrl: string | null;
  score: number | null;
  normalScore: number | null;
  loveScore: number | null;
  loveVoteCount: number | null;
  isWinner: boolean;
};

export type TournamentMatchTooltipData = {
  contestId?: string;
  voteHref?: string;
  detailsHref?: string;
  contestTitle: string;
  status: ContestStatus;
  scheduledStartsAt: string | null;
  scheduledEndsAt: string | null;
  resultVisible: boolean;
  breakdownVisible: boolean;
  loveVoteWeight: number | null;
  tiebreakExplanation: string | null;
  left: TournamentMatchTooltipParticipant | null;
  right: TournamentMatchTooltipParticipant | null;
  participants?: TournamentMatchTooltipParticipant[];
};

type Position = {
  left: number;
  top: number;
  width: number;
  placement: "top" | "bottom";
};

const VIEWPORT_GAP = 12;
const TOOLTIP_GAP = 8;
const TOOLTIP_DEFAULT_WIDTH = 260;
const TOOLTIP_MAX_WIDTH = 440;

function supportsHoverInteraction() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function ParticipantAvatar({
  participant,
  compact = false,
}: {
  participant: TournamentMatchTooltipParticipant | null;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded bg-[#F7EAD0]",
        compact ? "size-7" : "size-9",
      )}
    >
      {participant?.imageUrl ? (
        <VoteImage maxWidth={128} sizes="48px"
          src={participant.imageUrl}
          alt={`${participant.name} 图片`}
          className="size-full object-cover"
        />
      ) : (
        <UserRound className="size-4 text-[#B9854C]" aria-hidden="true" />
      )}
    </div>
  );
}

function ParticipantSummary({
  participant,
}: {
  participant: TournamentMatchTooltipParticipant | null;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
      <ParticipantAvatar participant={participant} />
      <CharacterName name={participant?.name ?? "待定"} characterId={participant?.characterId}
        className={cn(
          "min-w-0 break-words text-xs leading-4 text-[#3F2418]",
          participant?.isWinner ? "font-bold" : "font-medium",
        )}
      />
    </div>
  );
}

function BreakdownValue({ value }: { value: number | null | undefined }) {
  return (
    <span className="text-center font-semibold tabular-nums text-[#4A2B1B]">
      {value ?? "—"}
    </span>
  );
}

function totalVoteCount(participant: TournamentMatchTooltipParticipant | null) {
  if (!participant) return null;
  if (participant.normalScore === null || participant.loveVoteCount === null) {
    return null;
  }
  return participant.normalScore + participant.loveVoteCount;
}

function formatRemainingTime(remainingMilliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(remainingMilliseconds / 1000));
  const totalHours = Math.floor(totalSeconds / 3_600);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return totalHours >= 1
    ? `${totalHours} 小时 ${minutes} 分`
    : `${totalMinutes} 分 ${seconds} 秒`;
}

function MatchCountdown({ endsAt }: { endsAt: string | null }) {
  const now = useCurrentTime(null, 1000);
  const deadline = endsAt ? Date.parse(endsAt) : NaN;
  const remainingMilliseconds = now !== null && Number.isFinite(deadline)
    ? Math.max(0, deadline - now)
    : null;

  if (!endsAt) return <>未设置</>;
  if (remainingMilliseconds === null) return <>--</>;
  return (
    <span
      className={cn(
        remainingMilliseconds < 3_600_000 &&
          "match-countdown-urgent font-bold text-[#C43D3D]",
      )}
    >
      {formatRemainingTime(remainingMilliseconds)}
    </span>
  );
}

type MatchDisplayState = "upcoming" | "voting" | "closed" | "results";

export function resolveTournamentMatchPresentation(
  data: TournamentMatchTooltipData,
) {
  let displayState: MatchDisplayState = "upcoming";
  if (data.status === "voting") {
    displayState = "voting";
  } else if (data.resultVisible) {
    displayState = "results";
  } else if (data.status === "closed" || data.status === "published") {
    displayState = "closed";
  }

  const showResults =
    displayState === "results" ||
    (displayState === "voting" && data.resultVisible);
  const showBreakdown =
    displayState !== "voting" &&
    !(data.participants && data.participants.length !== 2) &&
    data.resultVisible &&
    data.breakdownVisible &&
    data.left !== null &&
    data.right !== null;

  return {
    displayState,
    showResults,
    showBreakdown,
    timeIsEnd: displayState === "closed" || displayState === "results",
    scoreQualifier:
      showResults && data.contestId && !data.breakdownVisible ? "（不含真爱票权重）" : null,
    tiebreakExplanation: showBreakdown || (!data.contestId && showResults) ? data.tiebreakExplanation : null,
  };
}

function MultiParticipantSummary({
  participants,
  showResults,
}: {
  participants: TournamentMatchTooltipParticipant[];
  showResults: boolean;
}) {
  if (participants.length === 0) {
    return (
      <div className="px-4 py-8 text-center text-xs text-muted-foreground">
        参赛者尚未公布
      </div>
    );
  }

  return (
    <div
      className="grid max-h-[min(50vh,26rem)] grid-flow-col grid-cols-2 gap-1.5 overflow-y-auto px-4 py-3"
      style={{
        gridTemplateRows: `repeat(${Math.ceil(participants.length / 2)}, minmax(0, auto))`,
      }}
    >
      {participants.map((participant, index) => (
        <div
          key={`${participant.name}-${index}`}
          className={cn(
            "flex min-w-0 items-center gap-2 rounded-xl border border-[#E8DCC3] bg-[#FFF8E8] p-1.5",
            showResults && contestRankStyles[index]?.row,
          )}
        >
          <ParticipantAvatar participant={participant} compact />
          {showResults ? (
            <span
              className={cn(
                "inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1 py-0.5 text-[9px] font-bold leading-none tabular-nums",
                contestRankStyles[index]?.badge ?? defaultContestRankBadgeStyle,
              )}
              aria-label={`第 ${index + 1} 名`}
            >
              {formatContestOrdinal(index + 1)}
            </span>
          ) : null}
          <CharacterName name={participant.name} characterId={participant.characterId}
            className={cn(
              "min-w-0 flex-1 break-words text-[11px] leading-4 text-[#3F2418]",
              showResults && index < 4 ? "font-bold" : "font-medium",
            )}
          />
          {showResults ? (
            <span
              className={cn(
                "inline-flex min-w-7 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                contestRankStyles[index]?.badge ?? defaultContestRankBadgeStyle,
              )}
            >
              {participant.score ?? "—"}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

const tooltipActionClassName = "mx-4 mb-3 block px-3 py-2 text-center text-xs font-medium";

function TooltipPanel({
  data,
  tooltipId,
  pinned,
  inBracket,
}: {
  data: TournamentMatchTooltipData;
  tooltipId: string;
  pinned: boolean;
  inBracket: boolean;
}) {
  const detailRadius = inBracket ? "rounded-[calc(1rem-2px)]" : "rounded-xl";
  const presentation = resolveTournamentMatchPresentation(data);
  const { displayState, showResults, showBreakdown, timeIsEnd } = presentation;
  const timeIsCountdown = displayState === "voting";
  const multiParticipantMode =
    data.participants !== undefined && data.participants.length !== 2;
  return (
    <div
      id={tooltipId}
      role="dialog"
      aria-label={`${data.contestTitle}比赛信息`}
      className="max-h-[calc(100dvh-24px)] overflow-x-hidden overflow-y-auto rounded-2xl border border-[#D8BF8B] bg-[#FFFCF4] shadow-[0_12px_35px_rgba(74,43,27,0.22)]"
    >
      {data.contestId ? <div className="border-b border-[#E8DCC3] px-4 py-3 text-center">
        <div className="text-[11px] font-medium text-[#8A6A45]">
          {timeIsCountdown ? "剩余时间" : timeIsEnd ? "结束时间" : "开始时间"}
        </div>
        <div className="mt-0.5 text-sm font-semibold text-[#4A2B1B]">
          {timeIsCountdown ? (
            <MatchCountdown endsAt={data.scheduledEndsAt} />
          ) : (
            formatDateTime(timeIsEnd ? data.scheduledEndsAt : data.scheduledStartsAt)
          )}
        </div>
      </div> : <div className="border-b border-[#E8DCC3] px-4 py-2 text-center text-sm font-semibold text-[#4A2B1B]">{data.contestTitle}</div>}

      {multiParticipantMode ? (
        <MultiParticipantSummary
          participants={data.participants ?? []}
          showResults={showResults}
        />
      ) : (
      <div className="px-4 py-3">
        <div
          className={cn(
            "grid items-start",
            showResults
              ? "grid-cols-[minmax(0,1fr)_92px_minmax(0,1fr)]"
              : "grid-cols-2 gap-6",
          )}
        >
          <ParticipantSummary participant={data.left} />
          {showResults ? (
            <div className="self-center text-center">
              <div className="text-[30px] font-bold leading-none tabular-nums text-[#4A2B1B]">
                {data.left?.score ?? "—"}
                <span className="mx-1.5 text-[#A58A68]">|</span>
                {data.right?.score ?? "—"}
              </div>
              {presentation.scoreQualifier ? (
                <div className="mt-1 whitespace-nowrap text-[10px] font-normal leading-3 text-[#A58A68]">
                  {presentation.scoreQualifier}
                </div>
              ) : null}
            </div>
          ) : null}
          <ParticipantSummary participant={data.right} />
        </div>
      </div>
      )}

      {displayState === "voting" && data.voteHref ? (
        <Link
          href={data.voteHref}
          className={cn(actionStyles.participation, tooltipActionClassName, detailRadius)}
        >
          进入投票
        </Link>
      ) : null}

      {showResults && data.contestId ? (
        <Link
          href={`/contests/${data.contestId}/results`}
          className={cn(actionStyles.view, tooltipActionClassName, detailRadius)}
        >
          查看完整结果
        </Link>
      ) : null}

      {displayState === "closed" ? (
        <div className={cn("mx-4 mb-3 bg-[#FFF8E8] px-3 py-2 text-center text-xs text-[#7A6040]", detailRadius)}>
          比赛结果尚未公开
        </div>
      ) : null}

      {showBreakdown ? (
        <>
          <div className={cn("mx-4 mb-3 grid grid-cols-[minmax(0,1fr)_92px_minmax(0,1fr)] items-center gap-y-1.5 bg-[#FFF8E8] py-2 text-xs", detailRadius)}>
            {data.contestId || data.left?.normalScore != null || data.right?.normalScore != null ? <>
              <BreakdownValue value={data.contestId ? totalVoteCount(data.left) : data.left?.normalScore} />
              <span className="text-center text-[#7A6040]">{data.contestId ? "总票数" : "普通票"}</span>
              <BreakdownValue value={data.contestId ? totalVoteCount(data.right) : data.right?.normalScore} />
            </> : null}
            {data.contestId || data.left?.loveVoteCount != null || data.right?.loveVoteCount != null ? <>
              <BreakdownValue value={data.left?.loveVoteCount} />
              <span className="flex items-center justify-center whitespace-nowrap text-[#7A6040]">
                <span className="relative inline-flex items-center justify-center">
                  <Heart
                    className="absolute right-full mr-1 size-3 -translate-y-1/2 fill-[#E9969F] text-[#E9969F]"
                    style={{ top: "50%" }}
                    aria-hidden="true"
                  />
                  真爱票
                  {data.loveVoteWeight !== null ? (
                    <span className={cn(
                      "absolute left-full top-1/2 ml-1 -translate-y-1/2 bg-[#F8D7DE] px-1 py-0.5 text-[9px] font-semibold leading-none text-[#B34A62]",
                      inBracket ? "rounded-[3px]" : "rounded-full",
                    )}>
                      x{data.loveVoteWeight}
                    </span>
                  ) : null}
                </span>
              </span>
              <BreakdownValue value={data.right?.loveVoteCount} />
            </> : null}
          </div>
        </>
      ) : null}
      {presentation.tiebreakExplanation ? (
        <div className={cn("mx-4 mb-3 bg-[#F1F1F1] px-3 py-2 text-center text-xs italic leading-5 text-[#666]", detailRadius)}>
          <div className="whitespace-pre-line">{presentation.tiebreakExplanation}</div>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 border-t border-[#E8DCC3] px-4 py-2.5">
        <span className="text-[11px] text-[#8A6A45]">
          {pinned ? "点击外部可关闭" : "点击比赛可固定显示"}
        </span>
        {data.contestId ? <Link
          href={data.detailsHref ?? `/contests/${data.contestId}`}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A5D2E] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9854C]"
        >
          进入比赛页面
          <ExternalLink className="size-3" aria-hidden="true" />
        </Link> : null}
      </div>
    </div>
  );
}

export function TournamentMatchTooltip({
  data,
  children,
  inBracket = false,
}: {
  data: TournamentMatchTooltipData;
  children: ReactNode;
  inBracket?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const tooltipId = useId();
  const open = hovered || focused || pinned;

  const cancelScheduledClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleHoverClose = useCallback(() => {
    cancelScheduledClose();
    closeTimerRef.current = setTimeout(() => setHovered(false), 120);
  }, [cancelScheduledClose]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const longestNameCharacters = Math.max(
      Array.from(data.left?.name ?? "").length,
      Array.from(data.right?.name ?? "").length,
      ...(data.participants ?? []).map(
        (participant) => Array.from(participant.name).length,
      ),
    );
    const multiParticipantMode =
      data.participants !== undefined && data.participants.length !== 2;
    const preferredWidth = Math.min(
      multiParticipantMode ? 560 : TOOLTIP_MAX_WIDTH,
      Math.max(
        multiParticipantMode ? 400 : TOOLTIP_DEFAULT_WIDTH,
        (multiParticipantMode ? 260 : 160) + longestNameCharacters * 16,
      ),
    );
    const width = Math.min(
      preferredWidth,
      Math.max(0, window.innerWidth - VIEWPORT_GAP * 2),
    );
    const panelHeight = panelRef.current?.offsetHeight ?? 250;
    const spaceAbove = rect.top - VIEWPORT_GAP;
    const placement = spaceAbove >= panelHeight + TOOLTIP_GAP ? "top" : "bottom";
    const top =
      placement === "top"
        ? Math.max(VIEWPORT_GAP, rect.top - panelHeight - TOOLTIP_GAP)
        : Math.max(
            VIEWPORT_GAP,
            Math.min(
              window.innerHeight - panelHeight - VIEWPORT_GAP,
              rect.bottom + TOOLTIP_GAP,
            ),
          );
    const centeredLeft = rect.left + rect.width / 2 - width / 2;
    const left = Math.min(
      window.innerWidth - width - VIEWPORT_GAP,
      Math.max(VIEWPORT_GAP, centeredLeft),
    );
    setPosition({ left, top, width, placement });
  }, [data.left?.name, data.participants, data.right?.name]);

  const hasPosition = position !== null;
  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const frame = requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition, hasPosition]);

  useEffect(() => {
    if (!pinned) return;
    function closeOnOutsidePointer(event: PointerEvent) {
      const target = event.target as Node;
      if (
        triggerRef.current?.parentElement?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setPinned(false);
      setHovered(false);
      setFocused(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPinned(false);
        setHovered(false);
        setFocused(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [pinned]);

  useEffect(
    () => () => {
      cancelScheduledClose();
    },
    [cancelScheduledClose],
  );

  function handleMouseEnter() {
    if (!supportsHoverInteraction()) return;
    cancelScheduledClose();
    setHovered(true);
  }

  function handleBlur(event: FocusEvent<HTMLButtonElement>) {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && panelRef.current?.contains(nextTarget)) return;
    setFocused(false);
  }

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    setPinned((current) => !current);
  }

  return (
    <>
      <div className="group relative isolate w-full min-w-0 max-w-full"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={scheduleHoverClose}
        onClick={(event) => {
          if (!(event.target as Element).closest("a,button")) setPinned(current => !current);
        }}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-label={data.contestTitle}
          className={cn("absolute inset-0 z-10 block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B9854C] focus-visible:ring-offset-2",
            inBracket ? "rounded-[3px]" : "rounded-2xl")}
          aria-expanded={open}
          aria-controls={open ? tooltipId : undefined}
          onFocus={() => setFocused(true)}
          onBlur={handleBlur}
          onClick={handleClick}
        />
        <div className="relative z-20 pointer-events-none text-left">{children}</div>
      </div>

      {open && position
        ? createPortal(
            <div
              ref={panelRef}
              className="fixed z-[100]"
              style={{ left: position.left, top: position.top, width: position.width }}
              data-placement={position.placement}
              onMouseEnter={() => {
                if (!supportsHoverInteraction()) return;
                cancelScheduledClose();
                setHovered(true);
              }}
              onMouseLeave={scheduleHoverClose}
              onFocusCapture={() => setFocused(true)}
              onBlurCapture={(event) => {
                const nextTarget = event.relatedTarget as Node | null;
                if (nextTarget && panelRef.current?.contains(nextTarget)) return;
                setFocused(false);
              }}
            >
              <TooltipPanel data={data} tooltipId={tooltipId} pinned={pinned} inBracket={inBracket} />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
