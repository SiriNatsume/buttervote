"use client";

import { CharacterOriginalName } from "@/components/character-original-name";
import {
  type CSSProperties,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ImageIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { actionStyles } from "@/lib/action-styles";
import { CharacterName } from "@/components/character-name";
import type { HallOfFameJourneyRow } from "@/lib/types";
import { cn } from "@/lib/utils";

export type HallOfFameGalleryItem = {
  id: string;
  resultId: string;
  resultRevision: number;
  journeyHref: string | null;
  characterId: string;
  eventTitle: string;
  winnerName: string;
  nameOriginal: string | null;
  workNames: string[];
  championCommentary: string;
  historicalJourney: HallOfFameJourneyRow[];
  isSystemTournament: boolean;
  posterUrl: string;
  thumbnailUrl: string;
};

function ActiveChampionDetails({ item, active }: { item: HallOfFameGalleryItem; active: boolean }) {
  const [journey, setJourney] = useState<{ items: HallOfFameJourneyRow[]; error?: string }>();
  useEffect(() => {
    if (!active || !item.isSystemTournament) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/hall-of-fame/${item.id}/journey`, { signal: controller.signal });
        if (!response.ok) throw new Error("无法读取夺冠历程");
        const data = await response.json() as { items: HallOfFameJourneyRow[] };
        if (!controller.signal.aborted) setJourney(data);
      } catch {
        if (!controller.signal.aborted) setJourney({ items: [], error: "夺冠历程暂时无法读取。" });
      }
    }
    void load();
    return () => controller.abort();
  }, [active, item.id, item.isSystemTournament]);

  const rows = item.isSystemTournament ? journey?.items : item.historicalJourney;
  const works = item.workNames.join("、");
  return (
    <div data-hall-scroll className="hall-carousel-details-scroll min-w-0 space-y-4 px-1 pb-1 text-left">
      <header className="min-w-0 space-y-1.5">
        <h2 className="break-words text-base font-medium text-[#8D673F] sm:text-lg">{item.eventTitle}</h2>
        <CharacterName name={item.winnerName} characterId={item.characterId} className="block break-words text-2xl font-semibold leading-tight text-[#5C321E] no-underline hover:underline sm:text-3xl" />
        <CharacterOriginalName as="p" name={item.nameOriginal} className="break-words text-sm text-muted-foreground" />
        {works && <p className="break-words text-sm text-muted-foreground">{works}</p>}
      </header>
      {item.championCommentary && <p aria-label="夺冠评述" className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{item.championCommentary}</p>}
      <section className="min-w-0 space-y-2 border-t pt-3" aria-label="夺冠历程">
        <h3 className="font-semibold text-[#5C321E]">夺冠历程</h3>
        {!rows ? <p role="status" className="text-xs text-muted-foreground">正在读取比赛成绩…</p>
          : journey?.error ? <p role="status" className="text-xs text-muted-foreground">{journey.error}</p>
          : rows.length === 0 ? <p className="text-xs text-muted-foreground">暂无比赛记录。</p>
          : <ul className="divide-y text-sm">
            {rows.map((row, index) => (
              <li key={index} className="flex min-w-0 items-center gap-2 py-1.5">
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className={cn("min-w-0 truncate text-muted-foreground", row.opponent && "max-w-[45%]")} title={row.stage}>{row.stage}</span>
                  {row.opponent && <span className="min-w-0 flex-1 truncate font-medium" title={row.opponent}>vs <CharacterName name={row.opponent} characterId={row.opponentCharacterId} /></span>}
                </span>
                <span className="max-w-[55%] shrink-0 truncate text-right font-semibold tabular-nums" title={row.score}>{row.score}</span>
              </li>
            ))}
          </ul>}
        {item.journeyHref && <Link href={item.journeyHref} prefetch={false} className="block pt-1 text-right text-sm font-medium text-primary underline-offset-4 hover:underline">查看完整赛事</Link>}
      </section>
    </div>
  );
}

export function HallOfFameGallery({
  items,
  errorMessage,
}: {
  items: HallOfFameGalleryItem[];
  errorMessage?: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find(item => item.id === selectedId);
  const [selection, setSelection] = useState<{ current: number; previous: number | null }>({ current: 0, previous: null });
  const activeIndex = Math.min(selection.current, Math.max(0, items.length - 1));
  const [loadedOriginalUrls, setLoadedOriginalUrls] = useState<Set<string>>(
    () => new Set(),
  );
  const viewportRef = useRef<HTMLDivElement>(null);
  const wheelLockedUntil = useRef(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const activeItem = items[activeIndex];
  const previousItem = items[activeIndex - 1];
  const nextItem = items[activeIndex + 1];
  useEffect(() => {
    if (!activeItem || activeItem.posterUrl === activeItem.thumbnailUrl || loadedOriginalUrls.has(activeItem.posterUrl)) return;

    let cancelled = false;
    const image = new Image();
    image.decoding = "async";
    image.addEventListener("load", () => {
      if (cancelled) return;
      setLoadedOriginalUrls((current) => {
        if (current.has(activeItem.posterUrl)) return current;
        const next = new Set(current);
        next.add(activeItem.posterUrl);
        return next;
      });
    });
    image.src = activeItem.posterUrl;

    return () => {
      cancelled = true;
    };
  }, [activeItem, loadedOriginalUrls]);

  function centerCard(index: number) {
    const next = Math.max(0, Math.min(items.length - 1, index));
    setSelection(current => next === current.current ? current : { current: next, previous: current.current });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    function handleWheel(event: WheelEvent) {
      if (event.ctrlKey) return;
      const vertical = Math.abs(event.deltaY) >= Math.abs(event.deltaX);
      const scrollable = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-hall-scroll]") : null;
      if (vertical && scrollable && scrollable.scrollHeight > scrollable.clientHeight) return;
      const delta = vertical ? event.deltaY : event.deltaX;
      if (!delta) return;
      const nextIndex = Math.max(0, Math.min(items.length - 1, activeIndex + (delta < 0 ? -1 : 1)));
      if (nextIndex === activeIndex) return;
      event.preventDefault();
      if (Date.now() < wheelLockedUntil.current) return;
      wheelLockedUntil.current = Date.now() + 480;
      setSelection(current => ({ current: nextIndex, previous: current.current }));
    }
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheel);
  }, [activeIndex, items.length]);

  function handlePosterClick(item: HallOfFameGalleryItem, index: number) {
    if (index !== activeIndex) {
      centerCard(index);
      return;
    }
    setSelectedId(item.id);
  }

  if (errorMessage) {
    return (
      <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/5 px-6 text-center">
        <CircleAlert className="mb-4 size-10 text-destructive" aria-hidden="true" />
        <h2 className="text-xl font-semibold text-[#5C321E]">冠军殿堂加载失败</h2>
        <p className="mt-2 text-sm text-muted-foreground">{errorMessage}</p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-[#E3C98F] bg-[#FFF8E8]/70 px-6 text-center">
        <ImageIcon className="mb-4 size-10 text-[#C99A54]" aria-hidden="true" />
        <h2 className="text-xl font-semibold text-[#5C321E]">冠军殿堂正在准备中</h2>
        <p className="mt-2 text-sm text-muted-foreground">历届胜者海报将在这里依次展出。</p>
      </div>
    );
  }

  return (
    <>
      <div className="relative">
        <div className="relative lg:px-16">
          {items.length > 1 ? (
            <button
              type="button"
              aria-controls="hall-of-fame-track"
              aria-label={
                previousItem
                  ? `查看上一位冠军：${previousItem.winnerName}`
                  : "已经是第一位冠军"
              }
              title={
                previousItem
                  ? `上一位：${previousItem.winnerName}`
                  : "已经是第一位冠军"
              }
              disabled={!previousItem}
              onClick={() => centerCard(activeIndex - 1)}
              className={`${actionStyles.view} absolute left-2 top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center backdrop-blur-sm disabled:cursor-not-allowed disabled:opacity-30 lg:flex`}
            >
              <ChevronLeft className="size-6" aria-hidden="true" />
            </button>
          ) : null}
          <div
            ref={viewportRef}
            tabIndex={0}
            role="region"
            aria-label="冠军殿堂轮播"
            onKeyDown={event => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                centerCard(activeIndex + (event.key === "ArrowRight" ? 1 : -1));
              }
            }}
            onTouchStart={event => {
              const touch = event.touches[0];
              touchStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
            }}
            onTouchEnd={event => {
              const start = touchStart.current;
              touchStart.current = null;
              const touch = event.changedTouches[0];
              if (!start || !touch) return;
              const dx = touch.clientX - start.x;
              const dy = touch.clientY - start.y;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) centerCard(activeIndex + (dx < 0 ? 1 : -1));
            }}
            onTouchCancel={() => { touchStart.current = null; }}
            className="hall-carousel-viewport overflow-clip py-3 touch-pan-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <div id="hall-of-fame-track" className="hall-carousel-track flex w-full items-center"
              style={{ "--hall-active-index": activeIndex } as CSSProperties}>
            {items.map((item, index) => (
              <div
                key={item.id}
                data-gallery-index={index}
                data-active={index === activeIndex}
                className="hall-carousel-card relative shrink-0"
              >
                <div className="hall-carousel-surface relative w-full overflow-hidden rounded-2xl border border-[#EED8AA]/70 bg-[#FFFCF4] p-3 text-left shadow-sm">
                  <div className="hall-carousel-poster-column">
                  <button
                    type="button"
                    onClick={() => handlePosterClick(item, index)}
                    aria-label={`查看${item.winnerName}的冠军海报`}
                    tabIndex={index === activeIndex ? 0 : -1}
                    className="group block aspect-[3/4] w-full overflow-hidden rounded-xl bg-[#F6E9CE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- The gallery uses prepared poster thumbnails and original images. */}
                    <img
                      src={loadedOriginalUrls.has(item.posterUrl) ? item.posterUrl : item.thumbnailUrl}
                      alt={`${item.eventTitle}胜者海报`}
                      loading={index === activeIndex ? "eager" : "lazy"}
                      decoding="async"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                    />
                  </button>
                  <div aria-hidden={index === activeIndex} inert={index === activeIndex} className="hall-carousel-caption overflow-hidden px-1 text-center">
                    <div className="pb-1 pt-3">
                    <div className="truncate text-xs text-muted-foreground">{item.eventTitle}</div>
                    <CharacterName name={item.winnerName} characterId={item.characterId} tabIndex={-1}
                      className="mt-1 block truncate text-xl font-semibold text-[#5C321E]" />
                    <div className="mt-1 truncate text-xs text-muted-foreground">{item.workNames.join("、") || "\u00a0"}</div>
                    </div>
                  </div>
                  </div>
                  <div className="hall-carousel-details" aria-hidden={index !== activeIndex} inert={index !== activeIndex}>
                    <div className="hall-carousel-details-inner">
                      {(index === activeIndex || index === selection.previous) && <ActiveChampionDetails key={`${item.resultId}:${item.resultRevision}:${item.characterId}`} item={item} active={index === activeIndex} />}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            </div>
          </div>
          {items.length > 1 ? (
            <button
              type="button"
              aria-controls="hall-of-fame-track"
              aria-label={
                nextItem
                  ? `查看下一位冠军：${nextItem.winnerName}`
                  : "已经是最后一位冠军"
              }
              title={
                nextItem
                  ? `下一位：${nextItem.winnerName}`
                  : "已经是最后一位冠军"
              }
              disabled={!nextItem}
              onClick={() => centerCard(activeIndex + 1)}
              className={`${actionStyles.view} absolute right-2 top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center backdrop-blur-sm disabled:cursor-not-allowed disabled:opacity-30 lg:flex`}
            >
              <ChevronRight className="size-6" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div
          className="mx-auto flex max-w-full items-center justify-center overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="冠军殿堂轮播位置"
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={`转到第 ${index + 1} 张海报`}
              aria-current={index === activeIndex ? "true" : undefined}
              onClick={() => centerCard(index)}
              className="group flex size-4 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                className={`block rounded-full transition-all duration-200 ${
                  index === activeIndex
                    ? "size-2 bg-[#B7792C]"
                    : "size-1.5 bg-[#D8C29A] group-hover:bg-[#C99A54]"
                }`}
              />
            </button>
          ))}
        </div>
      </div>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent
          aria-describedby={undefined}
          className="flex h-[calc(100dvh-2rem)] max-w-6xl items-center justify-center overflow-hidden border-0 bg-[#666666]/95 p-3 sm:p-5"
        >
          <DialogTitle className="sr-only">查看海报大图</DialogTitle>
          {selected ? (
            // eslint-disable-next-line @next/next/no-img-element -- Fullscreen poster viewing intentionally uses the uploaded original.
            <img
              src={selected.posterUrl}
              alt={`${selected.eventTitle}胜者海报`}
              decoding="async"
              className="max-h-full max-w-full object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
