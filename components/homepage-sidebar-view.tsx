"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { GroupContestControl } from "@/components/group-contest-control";
import type { HomepageSidebarData } from "@/lib/homepage-sidebar";
import { actionStyles } from "@/lib/action-styles";

type MatchFilter = "bracket" | "all" | "pending" | "voted";

export function HomepageMatchesView({
  data,
  mobile = false,
  hasBracket = false,
  bracket,
}: {
  data: Pick<HomepageSidebarData, "signedIn" | "personalDataAvailable" | "pendingCount" | "matches" | "referenceNow">;
  mobile?: boolean;
  hasBracket?: boolean;
  bracket?: ReactNode;
}) {
  const [filter, setFilter] = useState<MatchFilter>(mobile && hasBracket ? "bracket" : "all");
  const [expanded, setExpanded] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const showPersonal = data.signedIn && data.personalDataAvailable;
  const activeFilter = mobile || showPersonal ? filter : "all";
  const personalUnavailable = activeFilter === "voted" && !showPersonal;
  const filteredMatches = data.matches.filter((match) => !personalUnavailable && (
    activeFilter === "all" || (
      match.canParticipate && (activeFilter === "voted" ? match.hasVoted : !match.hasVoted)
    )
  ));
  const emptyMessage = personalUnavailable
    ? data.signedIn ? "暂时无法加载参与记录，请稍后重试" : "登录后查看已参与的对阵"
    : activeFilter === "pending" ? "当前没有待投的场次"
    : activeFilter === "voted" ? "尚未参与当前场次"
    : "暂无进行中的对阵";
  const headingId = mobile ? "homepage-mobile-ongoing-matches" : "homepage-ongoing-matches";
  const listId = mobile ? "homepage-mobile-ongoing-list" : "homepage-ongoing-list";
  const filters = mobile ? ([
    ["bracket", "对阵图"],
    ["all", "全部"],
    ["voted", "已参与"],
  ] as const) : ([
    ["all", "全部"],
    ["pending", `待我投票 ${data.pendingCount}`],
    ["voted", "已参与"],
  ] as const);

  useEffect(() => {
    if (!mobile || !hasBracket) return;

    // The hero keeps its desktop anchor, while mobile opens the merged panel.
    const openBracket = () => {
      if (!window.matchMedia("(max-width: 1023px)").matches) return;
      setFilter("bracket");
      setExpanded(false);
      sectionRef.current?.scrollIntoView({ block: "start" });
    };
    const onHashChange = () => {
      if (window.location.hash === "#featured-tournament-bracket") openBracket();
    };
    const heroLink = document.querySelector<HTMLAnchorElement>('[data-homepage-hero] a[href="#featured-tournament-bracket"]');
    const onHeroClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !window.matchMedia("(max-width: 1023px)").matches) return;
      event.preventDefault();
      openBracket();
    };

    onHashChange();
    heroLink?.addEventListener("click", onHeroClick);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      heroLink?.removeEventListener("click", onHeroClick);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [mobile, hasBracket]);

  return (
    <section ref={sectionRef} aria-labelledby={headingId} className="min-w-0 scroll-mt-24">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">进行中的对阵</h2>
        <span className="rounded-full bg-[#F4EAD7] px-2 py-0.5 text-xs tabular-nums text-muted-foreground">{data.matches.length}</span>
      </div>
      {mobile || showPersonal ? (
        <div className="mb-2 flex gap-1 rounded-2xl bg-[#F4EAD7]/60 p-1" role="group" aria-label="对阵筛选">
          {filters.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={activeFilter === value} onClick={() => { setFilter(value); setExpanded(false); }} className={`min-h-11 flex-1 rounded-xl px-1 text-xs transition-colors lg:min-h-8 ${activeFilter === value ? "bg-[#FFFCF4] font-medium text-[#6A3E21] shadow-sm" : "text-muted-foreground hover:bg-[#FFFCF4]/60"}`}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
      {activeFilter === "bracket" ? (
        <div aria-live="polite">
          {bracket ?? (
            <div className="rounded-2xl border border-dashed border-[#DFCBA5] px-5 py-7 text-center text-sm leading-6 text-muted-foreground">
              暂未配置首页对阵图
            </div>
          )}
        </div>
      ) : (
        <div id={listId} className="space-y-2.5" aria-live="polite" aria-atomic="false">
          {filteredMatches.length ? filteredMatches.map((match, index) => (
            <div
              key={match.id}
              data-homepage-match={match.id}
              className={!expanded && index >= 4 ? "hidden lg:block" : undefined}
            >
              {match.card ? (
                <GroupContestControl
                  contest={match.card}
                  referenceNow={data.referenceNow}
                  href={match.detailHref}
                />
              ) : (
                <Link href={match.detailHref} className="block rounded-2xl border border-[#DCC69F] bg-[#FFFCF4] p-3 text-sm">
                  {match.title}
                </Link>
              )}
            </div>
          )) : (
            <div className="rounded-2xl border border-dashed border-[#DFCBA5] px-5 py-7 text-center text-sm leading-6 text-muted-foreground">
              {emptyMessage}
              {personalUnavailable && !data.signedIn ? (
                <Link href="/login?returnTo=%2F%23homepage-mobile-ongoing-matches" className={`${actionStyles.view} mt-2 block min-h-11 w-full text-xs`}>前往登录</Link>
              ) : activeFilter !== "all" ? <button type="button" className={`${actionStyles.view} mt-2 block min-h-11 w-full text-xs lg:min-h-8`} onClick={() => setFilter("all")}>查看全部对阵</button> : null}
            </div>
          )}
        </div>
      )}
      {activeFilter !== "bracket" && filteredMatches.length > 4 ? (
        <button type="button" aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className={`${actionStyles.view} mt-2 flex min-h-11 w-full items-center justify-center gap-1 text-xs lg:hidden`}>
          {expanded ? "收起对阵" : `展开其余 ${filteredMatches.length - 4} 场`}
          <ChevronDown className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      ) : null}
    </section>
  );
}
