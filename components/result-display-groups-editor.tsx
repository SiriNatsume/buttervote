"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ResultDisplayGroup } from "@/lib/result-display-groups";

type DraftGroup = Omit<ResultDisplayGroup, "from"> & { from: number | null };

export function ResultDisplayGroupsEditor({ initialGroups, onChange }: {
  initialGroups: ResultDisplayGroup[];
  onChange: () => void;
}) {
  const [groups, setGroups] = useState<DraftGroup[]>(initialGroups);

  function update(next: DraftGroup[]) {
    setGroups(next);
    onChange();
  }

  function edit(index: number, values: Partial<DraftGroup>) {
    update(groups.map((group, current) => current === index ? { ...group, ...values } : group));
  }

  function move(index: number, offset: number) {
    const next = [...groups];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">排名分组</h2>
        <Button type="button" variant="outline" size="sm"
          onClick={() => update([...groups, { label: "", from: null, to: null }])}>
          <Plus className="size-4" />添加分组
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        分组同步用于所有展示位置。结束名次留空表示至末名，未覆盖的选手显示在「其他」。
      </p>
      <input type="hidden" name="displayGroups" value={JSON.stringify(groups)} />
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">当前展示完整排名。</p>
      ) : (
        <div className="space-y-2">
          {groups.map((group, index) => (
            <div key={index} className="grid grid-cols-2 items-end gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_auto]">
              <label className="col-span-2 space-y-1 text-sm sm:col-span-1">
                <span>组名</span>
                <Input value={group.label} maxLength={80} required aria-label={"分组 " + (index + 1) + " 组名"}
                  onChange={event => edit(index, { label: event.target.value })} />
              </label>
              <label className="space-y-1 text-sm">
                <span>起始名次</span>
                <Input type="number" min={1} max={2147483647} step={1} required value={group.from ?? ""}
                  aria-label={"分组 " + (index + 1) + " 起始名次"}
                  onChange={event => edit(index, { from: event.target.value === "" ? null : event.target.valueAsNumber })} />
              </label>
              <label className="space-y-1 text-sm">
                <span>结束名次</span>
                <Input type="number" min={1} max={2147483647} step={1} placeholder="至末名" value={group.to ?? ""}
                  aria-label={"分组 " + (index + 1) + " 结束名次"}
                  onChange={event => edit(index, { to: event.target.value === "" ? null : event.target.valueAsNumber })} />
              </label>
              <div className="col-span-2 flex justify-end gap-1 sm:col-span-1">
                <Button type="button" variant="ghost" size="icon" disabled={index === 0} aria-label={"上移分组 " + (index + 1)}
                  onClick={() => move(index, -1)}><ArrowUp /></Button>
                <Button type="button" variant="ghost" size="icon" disabled={index === groups.length - 1} aria-label={"下移分组 " + (index + 1)}
                  onClick={() => move(index, 1)}><ArrowDown /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={"移除分组 " + (index + 1)}
                  onClick={() => update(groups.filter((_, current) => current !== index))}><Trash2 /></Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
