"use client";

import { getDisplayWorkNames } from "@/lib/character-display-works";
import { useEffect, useId, useRef, useState } from "react";
import { Search, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VoteImage } from "@/components/vote-image";
import { getPublicImageUrl } from "@/lib/image/image-url";
import type { Character } from "@/lib/types";
import type { NominationCharacterSelection } from "@/lib/validation/nomination-character";

export type CatalogItem = Pick<Character, "id" | "name_zh" | "avatar_path" | "metadata">;
type Existing = Extract<NominationCharacterSelection, { kind: "existing" }>;
type CatalogPage = { items: CatalogItem[]; hasMore: boolean };
type SearchState = CatalogPage & { query: string; page: number; error?: string };

export async function readCharacterCatalog(query: string, page: number, signal: AbortSignal, withSources = false): Promise<CatalogPage> {
  const params = new URLSearchParams({ q: query, page: String(page) });
  if (withSources) params.set("withSources", "1");
  const response = await fetch(`/api/characters/catalog?${params}`, { signal });
  if (!response.ok) throw new Error("本站角色查询失败，请稍后重试。");
  return response.json();
}

export function CatalogCharacterDetails({ item }: { item: CatalogItem }) {
  const avatar = getPublicImageUrl(item.avatar_path);
  return (
    <>
      {avatar ? (
        <VoteImage src={avatar} alt="" width={40} height={40} maxWidth={128}
          sizes="40px" className="size-10 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <UserRound className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0">
        <span className="block break-words font-medium">{item.name_zh}</span>
        <span className="block break-words text-xs text-muted-foreground">{getDisplayWorkNames(item.metadata).join("、")}</span>
      </span>
    </>
  );
}

const SEARCH_DELAY_MS = 1000;

export function NominationCharacterAutocomplete({ text, disabled, onTextChange, onSelect, onExternal, withSources = false, label = "选择角色" }: {
  text: string;
  disabled?: boolean;
  onTextChange: (text: string) => void;
  onSelect: (item: Existing) => void;
  onExternal?: (query: string) => void;
  withSources?: boolean;
  label?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [result, setResult] = useState<SearchState>();
  const [loadingMore, setLoadingMore] = useState(false);
  const nextRequest = useRef<AbortController | null>(null);
  const keyword = text.trim();
  const expanded = open && !disabled;
  const current = result?.query === keyword && !composing ? result : undefined;

  useEffect(() => {
    if (!expanded || composing || !keyword) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await readCharacterCatalog(keyword, 1, controller.signal, withSources);
        if (!controller.signal.aborted) setResult({ ...data, query: keyword, page: 1 });
      } catch (error) {
        if (!controller.signal.aborted) setResult({
          items: [], hasMore: false, query: keyword, page: 1,
          error: error instanceof Error ? error.message : "本站角色查询失败。",
        });
      }
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [expanded, composing, keyword, withSources]);

  useEffect(() => () => nextRequest.current?.abort(), [keyword, expanded]);

  async function loadNextPage() {
    if (!current?.hasMore || loadingMore) return;
    const controller = new AbortController();
    nextRequest.current?.abort();
    nextRequest.current = controller;
    setLoadingMore(true);
    try {
      const page = current.page + 1;
      const data = await readCharacterCatalog(keyword, page, controller.signal, withSources);
      if (!controller.signal.aborted) {
        const seen = new Set(current.items.map(item => item.id));
        setResult({ ...data, query: keyword, page, items: [...current.items, ...data.items.filter(item => !seen.has(item.id))] });
      }
    } catch {
      if (!controller.signal.aborted) setResult({ ...current, error: "加载更多角色失败，请重试。" });
    } finally {
      if (nextRequest.current === controller) setLoadingMore(false);
    }
  }

  const options = [
    ...(current?.items ?? []).map(item => ({ key: item.id, content: <CatalogCharacterDetails item={item} /> })),
    ...(current?.hasMore ? [{ key: "more", content: loadingMore ? "正在加载…" : "加载更多角色" }] : []),
    ...(onExternal ? [{ key: "external", content: <><Search className="size-4" aria-hidden="true" />搜索外部来源</> }] : []),
  ];

  function selectOption(key: string) {
    if (key === "more") {
      void loadNextPage();
      return;
    }
    setOpen(false);
    if (key === "external") {
      onExternal?.(keyword);
      return;
    }
    const item = current?.items.find(candidate => candidate.id === key);
    if (item) onSelect({ kind: "existing", id: item.id, name: item.name_zh, avatarPath: item.avatar_path });
  }
  const index = options.findIndex(option => option.key === activeKey);
  useEffect(() => {
    if (expanded && activeKey) document.getElementById(`${id}-${activeKey}`)?.scrollIntoView({ block: "nearest" });
  }, [expanded, activeKey, id]);

  return (
    <div className="relative space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={`${id}-options`} aria-activedescendant={expanded && index >= 0 ? `${id}-${activeKey}` : undefined}
        autoComplete="off" placeholder="输入中文名、原文名或译名" maxLength={100} value={text} disabled={disabled}
        onFocus={() => { setActiveKey(null); setOpen(true); }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
        onChange={event => {
          setActiveKey(null);
          setOpen(true);
          onTextChange(event.currentTarget.value);
        }}
        onKeyDown={event => {
          if (composing || event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (!options.length) return;
            const next = event.key === "ArrowDown" ? (index + 1) % options.length
              : (index <= 0 ? options.length - 1 : index - 1);
            setActiveKey(options[next].key);
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === "Enter" && expanded) {
            event.preventDefault();
            if (index >= 0) selectOption(options[index].key);
          }
        }} />
      {expanded && (
        <div className="absolute inset-x-0 top-full z-20 rounded-lg border bg-popover py-1 shadow-lg">
          {keyword && !composing && (!current || current.error || current.items.length === 0) && (
            <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
              {current?.error ?? (current ? "未找到本站角色。" : "正在查询本站角色…")}
            </p>
          )}
          <ul id={`${id}-options`} role="listbox" aria-label="角色候选项" className="max-h-72 overflow-auto">
            {options.map(option => (
              <li key={option.key} id={`${id}-${option.key}`} role="option"
                aria-selected={option.key === activeKey}
                className={`flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted ${option.key === activeKey ? "bg-muted" : ""}`}
                onMouseDown={event => event.preventDefault()} onClick={() => selectOption(option.key)}>
                {option.content}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
