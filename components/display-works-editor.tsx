"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayWorkConfigError, normalizeDisplayWorks, type DisplayWorksConfig } from "@/lib/character-display-works";

export function DisplayWorksEditor({ value, onChange, disabled }: {
  value: DisplayWorksConfig;
  onChange: (value: DisplayWorksConfig) => void;
  disabled?: boolean;
}) {
  const [customName, setCustomName] = useState("");
  const config = normalizeDisplayWorks(value);
  const custom = config.custom_display_works ?? [];
  const selected = [...config.works, ...custom].filter(work => work.display_order != null)
    .sort((a, b) => a.display_order! - b.display_order!);
  const available = config.works.map((work, index) => ({ work, index })).filter(({ work }) => work.display_order == null);

  function changeOrder(order: number, swap: boolean) {
    const nextOrder = (current: 1 | 2 | null | undefined): 1 | 2 | null => {
      if (current == null) return null;
      if (swap) return current === 1 ? 2 : 1;
      return current === order ? null : 1;
    };
    onChange({
      works: config.works.map(work => ({ ...work, display_order: nextOrder(work.display_order) })),
      custom_display_works: custom.filter(work => swap || work.display_order !== order)
        .map(work => ({ ...work, display_order: nextOrder(work.display_order)! })),
    });
  }

  const nextOrder = selected.length === 0 ? 1 : 2;
  const error = displayWorkConfigError(config);

  function addCustomWork() {
    if (!customName.trim()) return;
    onChange({ ...config, custom_display_works: [...custom, { name: customName.trim(), display_order: nextOrder }] });
    setCustomName("");
  }

  return (
    <fieldset disabled={disabled} className="space-y-2 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">主显示作品</legend>
      <p className="text-xs text-muted-foreground">选择 1–2 个作品，可自定义名称及调整显示顺序。删除所属作品前请先取消选择。</p>
      {selected.map(work => (
        <div key={work.display_order} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 break-words">{work.name}</span>
          {custom.some(item => item === work) && <span className="text-xs text-muted-foreground">自定义</span>}
          {selected.length === 2 && <Button type="button" size="sm" variant="outline"
            onClick={() => changeOrder(work.display_order!, true)}>交换顺序</Button>}
          <Button type="button" size="sm" variant="ghost" onClick={() => changeOrder(work.display_order!, false)}>取消</Button>
        </div>
      ))}
      {selected.length < 2 && <>
        <select aria-label="选择所属作品" disabled={!available.length} className="w-full rounded-md border bg-background p-2 text-sm"
          value="" onChange={event => {
            const index = Number(event.target.value);
            onChange({ ...config, works: config.works.map((work, i) => i === index ? { ...work, display_order: nextOrder } : work) });
          }}>
          <option value="" disabled>选择所属作品</option>
          {available.map(({ work, index }) => <option key={index} value={index}>{work.name}</option>)}
        </select>
        <div className="flex gap-2">
          <Input aria-label="自定义主显示作品" placeholder="自定义作品名称" maxLength={300}
            value={customName} onChange={event => setCustomName(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                addCustomWork();
              }
            }} />
          <Button type="button" variant="outline" disabled={!customName.trim()} onClick={addCustomWork}>添加</Button>
        </div>
      </>}
      {error && config.works.length > 0 && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}
