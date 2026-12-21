"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, GitFork, History, LayoutGrid, Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useActiveSection } from "@/components/page-section-provider";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { HISTORY_FIXED_LINKS, HISTORY_OVERVIEW_HREF, SITE_SECTION_LABELS, type HistoryNavigationLink, type SiteSection } from "@/lib/navigation-layout";
import type { SiteNavigationData } from "@/lib/page-navigation";
import { cn } from "@/lib/utils";
import { DesktopCharacterSearch } from "@/components/desktop-character-search";

const icons = { home: LayoutGrid, results: GitFork, history: History, characters: Search };
const staticHrefs = { home: "/", characters: "/characters" };

function HistoryLinks({ links, pathname, onSelect, mobile = false }: { links: HistoryNavigationLink[]; pathname: string; onSelect?: () => void; mobile?: boolean }) {
  function renderLink(link: { href: string; label: string }, key: string) {
    const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
    const content = <Link href={link.href} prefetch={false} aria-current={active ? "page" : undefined} onClick={onSelect}
      className={cn("flex min-w-0 items-center rounded-lg px-3 text-sm transition-colors hover:bg-[#FFF0D4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", mobile ? "min-h-12 py-3" : "min-h-10 py-2", active ? "bg-[#FFF0D4] font-semibold text-primary" : "text-[#49372C]")}>
      <span className="min-w-0 break-words">{link.label}</span>
    </Link>;
    return <li key={key}>{mobile ? <DialogClose asChild>{content}</DialogClose> : content}</li>;
  }
  return <ul className={cn("space-y-0.5", mobile ? "p-2" : "p-1.5")}>
    {HISTORY_FIXED_LINKS.map(link => renderLink(link, link.href))}
    {links.length > 0 && <li role="separator" className="mx-2 my-1.5 border-t border-[#E9DBC0]" />}
    {links.map(link => renderLink(link, `${link.targetType}:${link.targetId}`))}
  </ul>;
}

function DesktopHistoryMenu({ links, pathname, active, className, children }: { links: HistoryNavigationLink[]; pathname: string; active: boolean; className: string; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => { setHovered(false); setPinned(false); };
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) { if (!container.current?.contains(event.target as Node)) close(); }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { close(); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div ref={container} className={cn(className, "items-stretch gap-0")} onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(true); }} onPointerLeave={() => setHovered(false)}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <Link href={HISTORY_OVERVIEW_HREF} aria-current={active ? (pathname === HISTORY_OVERVIEW_HREF ? "page" : "true") : undefined} onClick={close}
      className="flex items-center gap-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{children}</Link>
    <button ref={trigger} type="button" aria-label="展开赛事历史菜单" aria-expanded={open} aria-controls={open ? id : undefined} className="flex items-center px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => { if (pinned) close(); else setPinned(true); }}>
      <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
    </button>
    {open && <div id={id} className="absolute left-1/2 top-full z-50 w-max min-w-48 max-w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 pt-2">
      <div className="max-h-[min(65dvh,28rem)] overflow-y-auto overscroll-contain rounded-xl border border-[#E9DBC0] bg-[#FFFCF4] shadow-lg">
        <HistoryLinks links={links} pathname={pathname} onSelect={close} />
      </div>
    </div>}
  </div>;
}

function MobileHistoryMenu({ links, pathname, active, className, children }: { links: HistoryNavigationLink[]; pathname: string; active: boolean; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    function closeOnDesktop() { if (desktop.matches) setOpen(false); }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  return <Dialog open={open} onOpenChange={setOpen}>
    <div className="flex min-w-0 items-center justify-center">
      <Link href={HISTORY_OVERVIEW_HREF} aria-current={active ? (pathname === HISTORY_OVERVIEW_HREF ? "page" : "true") : undefined} className={cn(className, "flex-1")}>{children}</Link>
      <DialogTrigger asChild><button type="button" aria-label="展开赛事历史菜单" className={cn("flex min-h-11 w-7 shrink-0 items-center justify-center", active ? "text-[#AE4621]" : "text-[#88786B]")}><ChevronDown className="size-4" aria-hidden="true" /></button></DialogTrigger>
    </div>
    <DialogContent className="bottom-0 left-0 top-auto flex max-h-[min(75dvh,36rem)] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-2 overflow-hidden rounded-none rounded-t-2xl p-0 pb-[env(safe-area-inset-bottom,0px)] sm:p-0 sm:pb-[env(safe-area-inset-bottom,0px)] lg:hidden">
      <div className="px-5 pb-2 pt-5">
        <DialogTitle>赛事历史</DialogTitle>
        <DialogDescription className="sr-only">选择赛事查看历史结果</DialogDescription>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain border-t"><HistoryLinks links={links} pathname={pathname} mobile /></div>
    </DialogContent>
  </Dialog>;
}

export function SiteNavigation({ mobile = false, navigation }: { mobile?: boolean; navigation: SiteNavigationData }) {
  const pathname = usePathname();
  const activeSection = useActiveSection(navigation);
  if (!navigation.items.length) return mobile ? <span hidden data-site-bottom-nav-empty /> : null;

  function itemClass(section: SiteSection) {
    const active = section === activeSection;
    return mobile
      ? `flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 text-[10px] transition-colors ${active ? "font-semibold text-[#AE4621]" : "text-[#88786B]"}`
      : `relative flex items-center gap-[7px] whitespace-nowrap text-sm transition-colors hover:text-[#49372C] ${active ? "font-semibold text-[#49372C] after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-[#D96332]" : "text-[#867466]"}`;
  }

  return <nav aria-label={mobile ? "底部导航" : "主导航"}
    className={mobile ? "fixed inset-x-0 bottom-0 z-40 grid border-t border-[#E9E1D2] bg-[#FFFDF7]/95 px-2 backdrop-blur-[10px] sm:px-4 lg:hidden" : "hidden h-full min-w-0 items-stretch gap-3 lg:flex xl:gap-6 2xl:gap-8"}
    style={mobile ? { gridTemplateColumns: `repeat(${navigation.items.length}, minmax(0, 1fr))`, height: "calc(var(--site-bottom-nav-height) + env(safe-area-inset-bottom, 0px))", paddingBottom: "env(safe-area-inset-bottom, 0px)" } : undefined}>
    {navigation.items.map(section => {
      const active = section === activeSection;
      const Icon = icons[section];
      const className = itemClass(section);
      const content = <><Icon className={mobile ? "size-[19px]" : "size-[17px]"} strokeWidth={1.7} aria-hidden="true" /><span>{SITE_SECTION_LABELS[section]}</span></>;
      if (section === "history") {
        const Menu = mobile ? MobileHistoryMenu : DesktopHistoryMenu;
        return <Menu key={`${section}:${pathname}`} links={navigation.historyLinks} pathname={pathname} active={active} className={className}>{content}</Menu>;
      }
      if (section === "characters" && !mobile) return <DesktopCharacterSearch key={`${section}:${pathname}`} active={active} />;
      const href = section === "results" ? navigation.resultsHref : staticHrefs[section];
      return href ? <Link key={section} href={href} aria-current={active ? (pathname === href ? "page" : "true") : undefined} className={className}>{content}</Link>
        : <button key={section} type="button" disabled title="暂未配置默认入口" className={`${className} cursor-default opacity-50`}>{content}</button>;
    })}
  </nav>;
}
