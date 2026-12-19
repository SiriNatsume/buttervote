"use client";

import { useEffect, useId, useState } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { toUserFacingError } from "@/lib/action-error";
import { searchNominationCharacters } from "@/lib/character-search/client-search";
import { CHARACTER_SOURCE_LABELS, type CharacterSearchResponse, type CharacterSource } from "@/lib/character-search/types";
import { characterThumbnailUrl } from "@/lib/character-search/thumbnail-url";
import { mergeNominationSourceIds, nominationSourceEntries, readNominationSourceId } from "@/lib/validation/nomination-character";

type SourceResults = CharacterSearchResponse & { query: string; page: number; error?: string };
const SEARCH_DELAY_MS = 1000;

export function NominationSourcePicker({ provider, value, defaultQuery = "", onChange, disabled }: {
  provider: CharacterSource;
  value: string;
  defaultQuery?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const label = CHARACTER_SOURCE_LABELS[provider];
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [result, setResult] = useState<SourceResults>();
  const [manualError, setManualError] = useState("");
  const entries = [...new Set(nominationSourceEntries(value).map(entry => readNominationSourceId(provider, entry) ?? entry))];
  const selected = new Set(entries);
  const typedQuery = query.trim();
  const keyword = (typedQuery || defaultQuery.trim()).slice(0, 100);
  const manualId = readNominationSourceId(provider, typedQuery);
  const invalidReference = !manualId && /^(?:https?:|www\.|c?\d+$)/i.test(typedQuery);
  const multiple = provider !== "vndb";
  const expanded = open && !disabled;
  const current = result?.query === keyword ? result : undefined;
  const searching = expanded && Boolean(keyword) && !composing && !manualId && !invalidReference;
  const loading = searching && (!current || (current.page < page && !current.error));

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;
    let deadline: number | undefined;
    const timer = window.setTimeout(async () => {
      deadline = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 20000);
      try {
        const data = await searchNominationCharacters(keyword, provider, page, controller.signal);
        if (controller.signal.aborted) return;
        setResult(previous => {
          const earlier = page > 1 && previous?.query === keyword ? previous.items : [];
          const items = [...new Map([...earlier, ...data.items].map(item => [item.id, item])).values()];
          return { ...data, items, query: keyword, page };
        });
      } catch (error) {
        if (disposed || (controller.signal.aborted && !timedOut)) return;
        setResult(previous => ({
          ...((page > 1 && previous?.query === keyword) ? previous : { items: [], hasMore: false, errors: [], page: 0 }),
          query: keyword,
          error: timedOut ? "搜索超时，请稍后重试。" : toUserFacingError(error instanceof Error ? error.message : undefined),
        }));
      } finally {
        window.clearTimeout(deadline);
      }
    }, page === 1 && retry === 0 ? SEARCH_DELAY_MS : 0);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      controller.abort();
    };
  }, [searching, keyword, page, provider, retry]);

  function changeQuery(text: string, keepOpen = true) {
    setQuery(text);
    setManualError("");
    setOpen(keepOpen);
    setActiveKey(null);
    setPage(1);
    setRetry(0);
  }

  function addEntries(ids: string[], keepOpen = false) {
    onChange(mergeNominationSourceIds(provider, value, ids));
    changeQuery("", keepOpen);
  }

  function removeEntry(entry: string) {
    onChange(entries.filter(item => item !== entry).join("\n"));
  }

  const options = searching ? current?.items ?? [] : [];
  const optionKeys = manualId ? ["manual"] : [
    ...options.map(item => item.id),
    ...(searching && (current?.error || current?.errors.length || current?.hasMore) ? ["more"] : []),
  ];
  const activeIndex = activeKey ? optionKeys.indexOf(activeKey) : -1;

  function selectOption(key: string) {
    if (key === "manual" && manualId) {
      addEntries([manualId], multiple);
    } else if (key === "more") {
      if (loading) return;
      setActiveKey(null);
      if (current?.error) {
        setResult(page > 1 ? { ...current, error: undefined } : undefined);
        setRetry(count => count + 1);
      } else if (current?.hasMore) {
        setPage(current.page + 1);
      } else {
        setResult(undefined);
        setPage(1);
        setRetry(count => count + 1);
      }
    } else {
      const item = options.find(option => option.id === key);
      if (!item) return;
      if (selected.has(item.id)) {
        removeEntry(item.id);
      } else {
        if (!multiple) addEntries([item.id]);
        else onChange(mergeNominationSourceIds(provider, value, [item.id]));
      }
    }
  }

  useEffect(() => {
    if (expanded && activeKey) document.getElementById(`${id}-${activeKey}`)?.scrollIntoView({ block: "nearest" });
  }, [activeKey, expanded, id]);

  const optionClass = (key: string) =>
    `flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted ${activeKey === key ? "bg-muted" : ""}`;

  return (
    <div className="relative space-y-1.5" onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      if (manualId && !composing) addEntries([manualId]);
      else changeQuery("", false);
    }}>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
        {entries.map(entry => (
          <span key={entry} className="inline-flex max-w-full min-w-0 items-center gap-1 rounded border border-[#E5C681] bg-[#FFF1CF] py-0.5 pl-2 pr-0.5 text-xs font-medium text-[#684129]">
            <span className="truncate tabular-nums" title={entry}>{entry}</span>
            <button type="button" aria-label={`移除 ${label} 条目 ${entry}`} disabled={disabled}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[#F3DDA9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onMouseDown={event => event.preventDefault()} onClick={() => removeEntry(entry)}>
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        ))}
        <div className="flex min-w-32 flex-1 items-center gap-1">
          <input id={id} type="text" role="combobox" aria-autocomplete="list" aria-expanded={expanded}
            aria-controls={expanded ? `${id}-options` : undefined}
            aria-activedescendant={expanded && activeIndex >= 0 ? `${id}-${activeKey}` : undefined}
            autoComplete="off" spellCheck={false} maxLength={500} disabled={disabled}
            placeholder={multiple ? "搜索角色，或输入链接 / ID" : "搜索角色，或输入链接 / CID"}
            className="h-8 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
            value={query} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
            onChange={event => changeQuery(event.currentTarget.value)}
            onPaste={event => {
              const pasted = nominationSourceEntries(event.clipboardData.getData("text"));
              const ids = [...new Set(pasted.map(entry => readNominationSourceId(provider, entry)))];
              if (!ids.length || ids.some(entry => !entry)) return;
              event.preventDefault();
              if (provider === "vndb" && ids.length > 1) {
                setManualError("VNDB 只能填写一个角色 CID。");
                return;
              }
              addEntries(ids.filter((entry): entry is string => Boolean(entry)), multiple);
            }}
            onKeyDown={event => {
              if (composing || event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && expanded) {
                event.preventDefault();
                setOpen(false);
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setOpen(true);
                if (optionKeys.length) {
                  const next = event.key === "ArrowDown" ? (activeIndex + 1) % optionKeys.length
                    : (activeIndex <= 0 ? optionKeys.length - 1 : activeIndex - 1);
                  setActiveKey(optionKeys[next]);
                }
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (activeIndex >= 0 && expanded) selectOption(optionKeys[activeIndex]);
                else if (manualId) addEntries([manualId], multiple);
              } else if (event.key === "Backspace" && !query && entries.length) {
                removeEntry(entries[entries.length - 1]);
              }
            }} />
          <ChevronDown aria-hidden="true" className={`pointer-events-none size-4 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
        </div>
      </div>
      {manualError && <p role="alert" className="text-xs text-destructive">{manualError}</p>}
      {expanded && (
        <div className="absolute inset-x-0 top-full z-30 rounded-md border bg-popover py-1 shadow-lg">
          {searching && multiple && (
            <p className="px-3 pt-1 text-xs text-muted-foreground">
              {typedQuery ? "可多选" : `按「${keyword}」搜索 · 可多选`}
            </p>
          )}
          {searching && !multiple && !typedQuery && (
            <p className="px-3 pt-1 text-xs text-muted-foreground">按「{keyword}」搜索</p>
          )}
          {!manualId && (!searching || loading || current?.error || current?.errors.length || !options.length) && (
            <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
              {!keyword || composing ? "输入角色名查询，或粘贴条目链接。" : invalidReference ? "请输入此来源的有效角色链接或 ID。"
                : loading ? "正在查询…" : current?.error ?? current?.errors[0]?.message ?? "未找到可添加的角色。"}
            </p>
          )}
          <ul id={`${id}-options`} role="listbox" aria-label={`${label} 候选条目`}
            aria-multiselectable={multiple || undefined} className="max-h-56 overflow-auto">
            {manualId && (
              <li id={`${id}-manual`} role="option" aria-selected={selected.has(manualId)}
                className={optionClass("manual")} onMouseDown={event => event.preventDefault()} onClick={() => selectOption("manual")}>
                <Plus aria-hidden="true" className="size-4" /> 添加 {manualId}
              </li>
            )}
            {options.map(item => (
              <li key={item.id} id={`${id}-${item.id}`} role="option" aria-selected={selected.has(item.id)}
                className={optionClass(item.id)} onMouseDown={event => event.preventDefault()} onClick={() => selectOption(item.id)}>
                {item.thumbnailUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- The shared proxy bounds third-party thumbnail requests.
                  <img src={characterThumbnailUrl(provider, item.thumbnailUrl)} alt="" width={32} height={32}
                    loading="lazy" className="size-8 shrink-0 rounded bg-muted object-cover" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium tabular-nums">{item.id}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[item.name, item.works.join("、")].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {(multiple || selected.has(item.id)) && (
                  <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded border border-primary/45 text-primary">
                    {selected.has(item.id) && <Check className="size-3.5" />}
                  </span>
                )}
              </li>
            ))}
            {searching && current && (current.error || current.errors.length > 0 || current.hasMore) && (
              <li id={`${id}-more`} role="option" aria-selected={false} aria-disabled={loading || undefined}
                className={optionClass("more")} onMouseDown={event => event.preventDefault()} onClick={() => selectOption("more")}>
                {current.error || !current.hasMore ? "重新搜索" : loading ? "正在加载…" : "加载更多"}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
