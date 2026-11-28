"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function TournamentBracketScroll({
  votingMatches,
  children,
}: {
  votingMatches: Array<{ round: string; startsAt: string | null; endsAt: string | null }>;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || votingMatches.length === 0) return;

    const mobile = window.matchMedia("(max-width: 1023px)");
    let positioned = false;

    const showActiveRound = () => {
      if (positioned || !mobile.matches || container.clientWidth === 0) return;
      positioned = true;
      const now = Date.now();
      const activeMatch = votingMatches.find((match) =>
        (!match.startsAt || Date.parse(match.startsAt) <= now) &&
        (!match.endsAt || Date.parse(match.endsAt) > now),
      );
      if (!activeMatch) return;

      const round = activeMatch.round === "third_place" ? "final" : activeMatch.round;
      const target = container.querySelector<HTMLElement>(`[data-bracket-round="${round}"]`);
      if (!target) return;

      const left = target.getBoundingClientRect().left - container.getBoundingClientRect().left + container.scrollLeft;
      container.scrollTo({ left, behavior: "instant" });
    };

    // A bracket can mount inside a hidden responsive layout or tab.
    const observer = new ResizeObserver(showActiveRound);
    observer.observe(container);
    mobile.addEventListener("change", showActiveRound);
    showActiveRound();

    return () => {
      observer.disconnect();
      mobile.removeEventListener("change", showActiveRound);
    };
  }, [votingMatches]);

  return (
    <div
      ref={scrollRef}
      className="max-w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      data-bracket-share-scroll
    >
      {children}
    </div>
  );
}
