"use client";

import Link from "next/link";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { updateHistoryOverviewAction } from "@/lib/actions/history-overview-actions";
import { moveItem, ReorderButtons } from "@/components/reorder-buttons";
import { FormStatusFieldset } from "@/components/form-status-fieldset";
import { FormSubmitButton } from "@/components/form-submit-button";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CompetitionResult } from "@/lib/types";
import { formatDate } from "@/lib/time";

export type HistoryResultOption = Pick<CompetitionResult, "id" | "title" | "event_date" | "status"> & { hasImage: boolean };

export function HistoryOverviewForm({ resultIds, revision, options }: {
  resultIds: string[];
  revision: string | null;
  options: HistoryResultOption[];
}) {
  const [selected, setSelected] = useState(resultIds);
  const optionsById = new Map(options.map(option => [option.id, option]));
  const selectedSet = new Set(selected);
  const available = options.filter(option => !selectedSet.has(option.id));

  return (
    <TransitionActionForm action={updateHistoryOverviewAction}>
      <FormStatusFieldset className="space-y-5">
        <input type="hidden" name="revision" value={revision ?? ""} />
        {selected.map(id => <input key={id} type="hidden" name="resultId" value={id} />)}
        {selected.length ? <ul className="divide-y rounded-xl border bg-background/50">
          {selected.map((id, index) => {
            const result = optionsById.get(id);
            const label = result?.title ?? "已删除的最终排名";
            return <li key={id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 flex-1 space-y-1">
                {result ? <Link href={`/admin/results/${id}`} className="break-words font-medium hover:underline">{label}</Link>
                  : <span className="break-words font-medium text-destructive">{label}</span>}
                {result && <p className="text-sm text-muted-foreground">{[result.event_date && formatDate(result.event_date), result.status === "published" ? "已发布" : "待发布", !result.hasImage && "缺少赛事海报"].filter(Boolean).join(" · ")}</p>}
              </div>
              <div className="flex shrink-0 gap-1">
                <ReorderButtons index={index} count={selected.length} label={label} onMove={offset => setSelected(current => moveItem(current, index, offset))} />
                <Button type="button" variant="outline" size="icon" aria-label={`移除${label}`} onClick={() => setSelected(current => current.filter(value => value !== id))}><Trash2 className="size-4 text-destructive" /></Button>
              </div>
            </li>;
          })}
        </ul> : <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">尚未收录任何赛事。</p>}
        <div className="space-y-2">
          <Label htmlFor="history-result">添加最终排名</Label>
          <Select value="" disabled={!available.length} onValueChange={id => setSelected(current => [...current, id])}>
            <SelectTrigger id="history-result"><SelectValue placeholder="选择最终排名" /></SelectTrigger>
            <SelectContent>
              {available.map(result => <SelectItem key={result.id} value={result.id}>
                {result.title}{result.event_date ? ` · ${formatDate(result.event_date)}` : ""}{result.status !== "published" ? "（待发布）" : ""}
              </SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <FormSubmitButton loadingText="保存中...">保存总览设置</FormSubmitButton>
      </FormStatusFieldset>
    </TransitionActionForm>
  );
}
