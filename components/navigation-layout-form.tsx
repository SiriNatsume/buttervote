"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { updateNavigationLayoutAction } from "@/lib/actions/admin-actions";
import { historyTargetKey, SITE_SECTION_LABELS, type HistoryNavigationItem, type NavigationLayout } from "@/lib/navigation-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TransitionActionForm } from "@/components/transition-action-form";
import { FormStatusFieldset } from "@/components/form-status-fieldset";
import { FormSubmitButton } from "@/components/form-submit-button";

export type HistoryNavigationOption = Omit<HistoryNavigationItem, "label"> & { label: string };
const targetLabels = { group: "活动组", contest: "独立活动", page: "Markdown 页面" };

function moveItem<T>(items: T[], index: number, offset: number) {
  const next = [...items];
  const target = index + offset;
  if (target < 0 || target >= next.length) return items;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function ReorderButtons({ index, count, label, onMove }: { index: number; count: number; label: string; onMove: (offset: number) => void }) {
  return <div className="flex shrink-0 gap-1">
    <Button type="button" variant="outline" size="icon" disabled={index === 0} aria-label={`上移${label}`} onClick={() => onMove(-1)}><ArrowUp className="size-4" /></Button>
    <Button type="button" variant="outline" size="icon" disabled={index === count - 1} aria-label={`下移${label}`} onClick={() => onMove(1)}><ArrowDown className="size-4" /></Button>
  </div>;
}

export function NavigationLayoutForm({ value, revision, options }: { value: NavigationLayout; revision: string | null; options: HistoryNavigationOption[] }) {
  const [layout, setLayout] = useState(value);
  const optionsByKey = new Map(options.map(option => [historyTargetKey(option), option]));
  const selectedKeys = new Set(layout.historyItems.map(historyTargetKey));
  const available = options.filter(option => !selectedKeys.has(historyTargetKey(option)));
  return (
    <TransitionActionForm action={updateNavigationLayoutAction} successMessage="导航设置已保存">
      <FormStatusFieldset className="space-y-7">
        <input type="hidden" name="layout" value={JSON.stringify(layout)} />
        <input type="hidden" name="revision" value={revision ?? ""} />
        <section className="space-y-3" aria-labelledby="primary-navigation-heading">
          <h2 id="primary-navigation-heading" className="text-lg font-semibold">一级导航</h2>
          <div className="divide-y rounded-xl border bg-background/50">
            {layout.items.map((item, index) => (
              <div key={item.section} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span className="font-medium">{SITE_SECTION_LABELS[item.section]}</span>
                <div className="ml-auto flex items-center gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" aria-label={`显示${SITE_SECTION_LABELS[item.section]}`} checked={item.visible} className="size-4 accent-primary" onChange={event => setLayout(current => ({ ...current, items: current.items.map(row => row.section === item.section ? { ...row, visible: event.target.checked } : row) }))} />
                    显示
                  </label>
                  <ReorderButtons index={index} count={layout.items.length} label={SITE_SECTION_LABELS[item.section]} onMove={offset => setLayout(current => ({ ...current, items: moveItem(current.items, index, offset) }))} />
                </div>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">桌面端与移动端使用相同的顺序和可见性。</p>
        </section>
        <section className="space-y-3" aria-labelledby="history-navigation-heading">
          <h2 id="history-navigation-heading" className="text-lg font-semibold">历史赛事菜单</h2>
          {layout.historyItems.length ? <div className="divide-y rounded-xl border bg-background/50">
            {layout.historyItems.map((item, index) => {
              const key = historyTargetKey(item);
              const option = optionsByKey.get(key);
              const label = item.label || option?.label || "历史赛事";
              return <div key={key} className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words text-sm font-medium">{targetLabels[item.targetType]} · {option?.label ?? item.label ?? item.targetId}</p>
                    {!option && <p className="text-xs text-destructive">目标已删除或不可公开访问，公开菜单将隐藏此项。</p>}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <ReorderButtons index={index} count={layout.historyItems.length} label={label} onMove={offset => setLayout(current => ({ ...current, historyItems: moveItem(current.historyItems, index, offset) }))} />
                    <Button type="button" variant="outline" size="icon" aria-label={`移除${label}`} onClick={() => setLayout(current => ({ ...current, historyItems: current.historyItems.filter(row => historyTargetKey(row) !== key) }))}><Trash2 className="size-4 text-destructive" /></Button>
                  </div>
                </div>
                <Label htmlFor={`history-label-${key}`} className="text-xs text-muted-foreground">显示名称（可选）</Label>
                <Input id={`history-label-${key}`} value={item.label ?? ""} maxLength={160} placeholder={option?.label ?? "自定义显示名称"} onChange={event => setLayout(current => ({ ...current, historyItems: current.historyItems.map(row => historyTargetKey(row) === key ? { ...row, label: event.target.value || null } : row) }))} />
              </div>;
            })}
          </div> : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">暂无历史赛事入口。</p>}
          <Label htmlFor="history-navigation-target">添加历史赛事入口</Label>
          <Select value="" disabled={!available.length} onValueChange={key => {
            const option = optionsByKey.get(key);
            if (option) setLayout(current => ({ ...current, historyItems: [...current.historyItems, { targetType: option.targetType, targetId: option.targetId, label: null }] }));
          }}>
            <SelectTrigger id="history-navigation-target"><SelectValue placeholder="选择活动组、独立活动或 Markdown 页面" /></SelectTrigger>
            <SelectContent>{available.map(option => <SelectItem key={historyTargetKey(option)} value={historyTargetKey(option)}>{targetLabels[option.targetType]} · {option.label}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">显示名称留空时使用目标标题。没有可公开访问的子项时，历史赛事入口自动隐藏。</p>
        </section>
        <FormSubmitButton className="w-full sm:w-auto" loadingText="保存中...">保存导航设置</FormSubmitButton>
      </FormStatusFieldset>
    </TransitionActionForm>
  );
}
