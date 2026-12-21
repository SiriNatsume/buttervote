"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { VoteImage } from "@/components/vote-image";
import { getPublicImageUrl } from "@/lib/image/image-url";
import type { Database } from "@/lib/types";
import { cn } from "@/lib/utils";

type SearchPage = Database["public"]["Functions"]["search_characters"]["Returns"];
type SearchResult = { query: string; items: SearchPage["items"]; error?: string };

const SEARCH_DELAY_MS = 400;
const SUGGESTION_LIMIT = 8;

export function DesktopCharacterSearch({ active }: { active: boolean }) {
  const router = useRouter();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [result, setResult] = useState<SearchResult>();
  const keyword = text.trim();
  const expanded = open && !!keyword && !composing;
  const current = result?.query === keyword ? result : undefined;
  const items = current?.items ?? [];
  const query = new URLSearchParams({ search_text: keyword });
  const searchHref = keyword ? `/characters?${query}` : "/characters";

  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ search_text: keyword });
        const response = await fetch(`/api/characters/directory?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("角色查询失败");
        const data: SearchPage = await response.json();
        if (!controller.signal.aborted) setResult({ query: keyword, items: data.items.slice(0, SUGGESTION_LIMIT) });
      } catch {
        if (!controller.signal.aborted) setResult({ query: keyword, items: [], error: "查询失败，请重试。" });
      }
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [expanded, keyword]);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    function outside(event: PointerEvent) {
      if (!form.current?.contains(event.target as Node)) setOpen(false);
    }
    function onResize() {
      if (!desktop.matches) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    desktop.addEventListener("change", onResize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);

  useEffect(() => {
    if (expanded && activeIndex >= 0) document.getElementById(`${id}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [expanded, activeIndex, id]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  return (
    <form ref={form} action="/characters" role="search" aria-label="角色查询"
      className="relative w-52 min-w-28 self-center xl:w-64"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onSubmit={event => {
        event.preventDefault();
        if (composing) return;
        close();
        router.push(searchHref);
      }}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input type="search" name="search_text" role="combobox" aria-label="搜索角色或作品" aria-autocomplete="list"
        aria-expanded={expanded} aria-controls={expanded ? `${id}-options` : undefined}
        aria-activedescendant={expanded && items[activeIndex] ? `${id}-${activeIndex}` : undefined}
        autoComplete="off" maxLength={100} placeholder="搜索角色或作品" value={text}
        className={cn("h-9 rounded-full pl-9 pr-3", active && "border-primary/50")}
        onFocus={() => { setActiveIndex(-1); setOpen(true); }}
        onClick={() => { setActiveIndex(-1); setOpen(true); }}
        onChange={event => { setText(event.currentTarget.value); setOpen(true); setActiveIndex(-1); }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={event => { setText(event.currentTarget.value); setComposing(false); }}
        onKeyDown={event => {
          if (composing || event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (items.length) setActiveIndex(index => event.key === "ArrowDown"
              ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1));
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            close();
          } else if (event.key === "Enter" && expanded && items[activeIndex]) {
            event.preventDefault();
            close();
            router.push(`/characters/${items[activeIndex].id}`);
          }
        }} />
      {expanded && (
        <div className="absolute left-0 top-full z-50 mt-2 w-[max(100%,20rem)] max-w-[calc(100vw-2rem)] rounded-xl border bg-popover shadow-lg">
          {(!current || current.error || items.length === 0) && (
            <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
              {current?.error ?? (current ? "未找到匹配的角色。" : "正在搜索…")}
            </p>
          )}
          <ul id={`${id}-options`} role="listbox" aria-label="匹配角色" className="max-h-[min(55dvh,24rem)] overflow-y-auto overscroll-contain p-1">
            {items.map((item, index) => {
              const avatar = getPublicImageUrl(item.avatar_path);
              return <li key={item.id} role="presentation">
                <Link href={`/characters/${item.id}`} prefetch={false} role="option" id={`${id}-${index}`}
                  aria-selected={index === activeIndex} tabIndex={-1}
                  className={cn("flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-accent", index === activeIndex && "bg-accent")}
                  onMouseDown={event => event.preventDefault()} onClick={close}>
                  {avatar ? <VoteImage src={avatar} alt="" width={36} height={36} loading="lazy" maxWidth={128} sizes="36px"
                    className="size-9 shrink-0 rounded-md object-cover" />
                    : <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><UserRound className="size-4" aria-hidden="true" /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name_zh}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.work_names.join("、")}</span>
                  </span>
                </Link>
              </li>;
            })}
          </ul>
          <Link href={searchHref} prefetch={false} onClick={close}
            className="flex items-center justify-center gap-2 rounded-b-xl border-t px-3 py-2.5 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            查看全部结果
          </Link>
        </div>
      )}
    </form>
  );
}
