"use client";

import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type NamedReference = { name: string; vndb_id?: string; display_order?: 1 | 2 | null };
type SearchResult = NamedReference & { alternate?: string };

export function CharacterNamedReferencePicker({ kind, values, onChange, disabled }: {
  kind: "work" | "voice";
  values: NamedReference[];
  onChange: (values: NamedReference[]) => void;
  disabled?: boolean;
}) {
  const title = kind === "work" ? "所属作品" : "配音声优";
  const idLabel = kind === "work" ? "VNDB v-id" : "VNDB s-id";
  const id = useId();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ query: string; items: SearchResult[]; error?: boolean }>();
  const query = text.trim();
  const open = focused && Boolean(query) && !disabled;

  useEffect(() => {
    if (!open || query.length > 100) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ kind, q: query });
        const response = await fetch(`/api/characters/vndb-references?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("VNDB search failed");
        const { items } = await response.json() as { items: SearchResult[] };
        if (!controller.signal.aborted) setResult({ query, items });
      } catch {
        if (!controller.signal.aborted) setResult({ query, items: [], error: true });
      }
    }, 600);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [kind, open, query]);

  const current = result?.query === query ? result : undefined;
  const options = (current?.items ?? []).filter(item => !values.some(value => value.vndb_id === item.vndb_id));
  const manual = Boolean(query) && !values.some(value => value.name === query);
  const count = options.length + Number(manual);

  function add(value: NamedReference) {
    const match = values.findIndex(item => item.name === value.name && !item.vndb_id);
    if (match >= 0) onChange(values.map((item, index) => index === match ? { ...item, ...value } : item));
    else if (values.length < 30) onChange([...values, value]);
    setText("");
    setActive(-1);
  }

  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{title}</Label>
      {values.map((value, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] gap-2">
          <Input aria-label={`${title} ${index + 1} 名称`} value={value.name} required maxLength={300} disabled={disabled}
            onChange={event => onChange(values.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} />
          <Input aria-label={`${title} ${index + 1} ${idLabel}`} placeholder={idLabel} value={value.vndb_id ?? ""}
            pattern={kind === "work" ? "v[1-9][0-9]*" : "s[1-9][0-9]*"} disabled={disabled}
            onChange={event => onChange(values.map((item, i) => i === index ? { ...item, vndb_id: event.target.value.trim() || undefined } : item))} />
          <Button type="button" variant="ghost" size="icon" disabled={disabled || (kind === "work" && value.display_order != null)} aria-label={`移除${title} ${index + 1}`}
            onClick={() => onChange(values.filter((_, i) => i !== index))}><X className="size-4" /></Button>
        </div>
      ))}
      <div className="relative">
        <Input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open && active >= 0 && active < count ? `${id}-option-${active}` : undefined}
          placeholder={`搜索 VNDB 或手工添加${title}`} value={text} maxLength={300} autoComplete="off"
          disabled={disabled || values.length >= 30}
          onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setActive(-1); }}
          onChange={event => { setText(event.target.value); setFocused(true); setActive(-1); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !query) return;
            if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setFocused(false); }
            if ((event.key === "ArrowDown" || event.key === "ArrowUp") && count) {
              event.preventDefault();
              setFocused(true);
              setActive(index => event.key === "ArrowDown" ? (index + 1) % count : index <= 0 ? count - 1 : index - 1);
            }
            if (event.key === "Enter") {
              event.preventDefault();
              const selected = open ? options[active] : undefined;
              if (selected) add({ name: selected.name, vndb_id: selected.vndb_id });
              else if (manual) add({ name: query });
            }
          }} />
        {open && (
          <div className="absolute z-30 mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md">
            {query.length <= 100 && !current && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">正在搜索 VNDB…</p>}
            {current?.error && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">暂时无法搜索 VNDB，仍可手工填写。</p>}
            <ul id={`${id}-options`} role="listbox" aria-label={`${title}候选项`} className="max-h-56 overflow-y-auto">
              {options.map(({ name, vndb_id, alternate }, index) => (
                <li key={vndb_id} id={`${id}-option-${index}`} role="option" aria-selected={active === index}
                  className="cursor-pointer px-3 py-2 text-sm hover:bg-accent aria-selected:bg-accent"
                  onMouseDown={event => event.preventDefault()} onClick={() => add({ name, vndb_id })}>
                  <span>{name}</span> <span className="text-xs text-muted-foreground">{vndb_id}{alternate && ` · ${alternate}`}</span>
                </li>
              ))}
              {manual && <li id={`${id}-option-${options.length}`} role="option" aria-selected={active === options.length}
                className="cursor-pointer break-all px-3 py-2 text-sm hover:bg-accent aria-selected:bg-accent"
                onMouseDown={event => event.preventDefault()} onClick={() => add({ name: query })}>手工添加「{query}」</li>}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
