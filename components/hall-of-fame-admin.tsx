"use client";

import { FormEvent, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  GripVertical,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteHallOfFameEntryAction,
  reorderHallOfFameEntriesAction,
} from "@/lib/actions/hall-of-fame-actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { moveItem, ReorderButtons } from "@/components/reorder-buttons";
import { LoadingButton } from "@/components/loading-button";
import {
  HALL_OF_FAME_IMAGE_TYPES,
  HALL_OF_FAME_MAX_FILE_SIZE,
  HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE,
  hallOfFameIssues,
} from "@/lib/hall-of-fame";
import { getImageThumbnailBlob } from "@/lib/image/crop-image";
import type { HallOfFameJourneyRow, HallOfFameResultOption } from "@/lib/types";
import { resultDestinationHref } from "@/lib/competition-results";
import { resultImageHref } from "@/lib/result-image";
import { CharacterName } from "@/components/character-name";
import { NominationCharacterAutocomplete } from "@/components/nomination-character-autocomplete";

export type HallOfFameAdminEntry = {
  id: string;
  resultId: string | null;
  reviewedCharacterId: string | null;
  titleOverride: string | null;
  eventTitle: string;
  winnerName: string;
  workName: string;
  championCommentary: string;
  historicalJourney: HallOfFameJourneyRow[];
  manualPosterUrl: string | null;
  posterUrl: string | null;
  thumbnailUrl: string | null;
  posterSource: "manual" | "result" | null;
  posterWarning: string | null;
  journeyHref: string | null;
  issues: string[];
};

type EditorValue = {
  entryId: string | null;
  resultId: string;
  titleOverride: string;
  workName: string;
  championCommentary: string;
  historicalJourney: HallOfFameJourneyRow[];
  manualPosterUrl: string | null;
  useResultPoster: boolean;
  hasNewPoster: boolean;
};

const emptyEditor: EditorValue = {
  entryId: null,
  resultId: "",
  titleOverride: "",
  workName: "",
  championCommentary: "",
  historicalJourney: [],
  manualPosterUrl: null,
  useResultPoster: true,
  hasNewPoster: false,
};

export function HallOfFameAdmin({
  entries,
  results,
}: {
  entries: HallOfFameAdminEntry[];
  results: HallOfFameResultOption[];
}) {
  const router = useRouter();
  const [orderDraft, setOrderDraft] = useState<{
    ids: string[]; source: HallOfFameAdminEntry[]; saved: boolean;
  } | null>(null);
  const activeDraft = orderDraft && (!orderDraft.saved || orderDraft.source === entries) ? orderDraft : null;
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  const draftIds = new Set(activeDraft?.ids);
  // Keep only the local ordering; names, images and membership come from the latest props.
  const orderedEntries = activeDraft ? [
    ...activeDraft.ids.flatMap((id) => entriesById.has(id) ? [entriesById.get(id)!] : []),
    ...entries.filter((entry) => !draftIds.has(entry.id)),
  ] : entries;
  const orderDirty = Boolean(activeDraft && !activeDraft.saved && orderedEntries.some((entry, index) => entry.id !== entries[index]?.id));
  const [editor, setEditor] = useState<EditorValue | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pending, startTransition] = useTransition();
  const selectedResult = results.find(result => result.result_id === editor?.resultId);
  const editedEntry = entries.find(entry => entry.id === editor?.entryId);
  const linkedEntries = new Map(entries.flatMap(entry => entry.resultId ? [[entry.resultId, entry.id] as const] : []));
  const manualPoster = Boolean(editor && !editor.useResultPoster && (editor.manualPosterUrl || editor.hasNewPoster));
  const currentPosterUrl = editor && !editor.useResultPoster && editor.manualPosterUrl
    ? editor.manualPosterUrl
    : selectedResult?.has_image ? resultImageHref(selectedResult.result_id, selectedResult.revision) : null;
  const editorIssues = editor ? hallOfFameIssues(selectedResult, {
    workName: editor.workName,
    hasManualPoster: manualPoster,
    reviewedCharacterId: selectedResult?.character_id ?? null,
    hasCuratedContent: Boolean(editor.championCommentary.trim() || editor.historicalJourney.length),
  }) : [];

  function editEntry(entry: HallOfFameAdminEntry) {
    setEditor({
      ...emptyEditor,
      entryId: entry.id,
      resultId: entry.resultId ?? "",
      titleOverride: entry.titleOverride ?? "",
      workName: entry.workName,
      championCommentary: entry.championCommentary,
      historicalJourney: entry.historicalJourney,
      manualPosterUrl: entry.manualPosterUrl,
      useResultPoster: !entry.manualPosterUrl,
    });
  }

  function moveEntry(index: number, offset: -1 | 1) {
    const destination = index + offset;
    if (destination < 0 || destination >= orderedEntries.length) return;
    const next = [...orderedEntries];
    [next[index], next[destination]] = [next[destination], next[index]];
    setOrderDraft({ ids: next.map((entry) => entry.id), source: entries, saved: false });
  }

  function updateJourneyRow(index: number, change: Partial<HallOfFameJourneyRow>) {
    setEditor(current => current ? { ...current, historicalJourney: current.historicalJourney.map((row, position) =>
      position === index ? { ...row, ...change } : row) } : current);
  }

  function dropBefore(targetId: string) {
    if (!draggingId || draggingId === targetId) return;
    const sourceIndex = orderedEntries.findIndex((entry) => entry.id === draggingId);
    const targetIndex = orderedEntries.findIndex((entry) => entry.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const next = [...orderedEntries];
    const [moved] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, moved);
    setOrderDraft({ ids: next.map((entry) => entry.id), source: entries, saved: false });
    setDraggingId(null);
  }

  function saveOrder() {
    startTransition(async () => {
      const result = await reorderHallOfFameEntriesAction(
        orderedEntries.map((entry) => entry.id),
      );
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      // A later edit must remain dirty if it was made while this save was in flight.
      setOrderDraft((current) => current === orderDraft && current ? { ...current, saved: true } : current);
      toast.success(result.message);
      router.refresh();
    });
  }

  function deleteEntry(entry: HallOfFameAdminEntry) {
    if (!window.confirm(`确定删除「${entry.winnerName}」及其手动上传的海报吗？此操作不可撤销。`)) {
      return;
    }
    startTransition(async () => {
      const result = await deleteHallOfFameEntryAction(entry.id);
      if (!result.ok) {
        toast.error(result.error);
        router.refresh();
        return;
      }
      if (result.warning) {
        toast.warning(result.warning);
      } else {
        toast.success(result.message);
      }
      router.refresh();
    });
  }

  async function submitEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setSubmitting(true);
    try {
      const formData = new FormData(event.currentTarget);
      if (editor.entryId) formData.set("entryId", editor.entryId);
      formData.set("reviewedCharacterId", selectedResult?.character_id ?? "");
      formData.set("useResultPoster", String(editor.useResultPoster));
      if (!selectedResult?.tournament_id && editor.historicalJourney.some(row => row.opponent.trim() && !row.opponentCharacterId)) {
        throw new Error("请从本站角色搜索结果中选择对手，或清空多人比赛的对手栏。");
      }
      formData.set("historicalJourney", JSON.stringify(selectedResult?.tournament_id ? [] : editor.historicalJourney.map(({ stage, opponentCharacterId, score }) => ({ stage, opponentCharacterId, score }))));
      if (editor.useResultPoster) formData.delete("poster");
      const poster = formData.get("poster");
      if (poster instanceof File && poster.size > 0) {
        if (
          !HALL_OF_FAME_IMAGE_TYPES.includes(
            poster.type as (typeof HALL_OF_FAME_IMAGE_TYPES)[number],
          ) ||
          poster.size > HALL_OF_FAME_MAX_FILE_SIZE
        ) {
          throw new Error("仅支持 20MB 以内的 JPEG、PNG 或 WebP 图片。");
        }

        const thumbnail = await getImageThumbnailBlob(poster, {
          maxWidth: 480,
          maxHeight: 640,
          maxSizeBytes: HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE,
        });
        const extension = thumbnail.blob.type === "image/jpeg" ? "jpg" : "webp";
        formData.set("thumbnail", thumbnail.blob, `thumbnail.${extension}`);
      }
      const response = await fetch("/api/admin/hall-of-fame", {
        method: "POST",
        body: formData,
      });
      const result = (await response.json()) as { ok?: boolean; error?: string; warning?: string };
      if (!response.ok) throw new Error(result.error || "保存失败。");
      if (result.warning) {
        toast.warning(result.warning);
      } else {
        toast.success(editor.entryId ? "冠军殿堂条目已更新。" : "冠军殿堂条目已创建。");
      }
      setEditor(null);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          拖拽或使用箭头调整顺序，公开页面将从左到右展示。
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <LoadingButton
            type="button"
            variant="outline"
            loading={pending}
            loadingText="保存中..."
            disabled={!orderDirty}
            onClick={saveOrder}
          >
            <Save />保存排序
          </LoadingButton>
          <Button type="button" onClick={() => setEditor({ ...emptyEditor })}>
            <Plus />新增条目
          </Button>
        </div>
      </div>

      {orderedEntries.length > 0 ? (
        <div className="grid gap-3">
          {orderedEntries.map((entry, index) => (
            <div
              key={entry.id}
              draggable
              onDragStart={() => setDraggingId(entry.id)}
              onDragEnd={() => setDraggingId(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => dropBefore(entry.id)}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-[#EED8AA]/70 bg-[#FFF8E8]/60 p-3 sm:grid-cols-[auto_4.5rem_minmax(0,1fr)_auto]"
            >
              <GripVertical className="hidden cursor-grab text-muted-foreground sm:block" aria-label="拖拽排序" />
              {entry.thumbnailUrl ? (
                <button type="button" onClick={() => setPreviewUrl(entry.posterUrl)}
                  className="h-24 w-[4.5rem] shrink-0 overflow-hidden rounded-xl bg-[#F6E9CE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label={`预览${entry.winnerName}的海报`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- Use the resolved poster or its prepared thumbnail. */}
                  <img src={entry.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                </button>
              ) : <div className="flex h-24 items-center justify-center rounded-xl border border-dashed text-center text-xs text-muted-foreground">缺少海报</div>}
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs text-muted-foreground">{entry.eventTitle}</div>
                <div className="truncate font-semibold text-[#5C321E]">{entry.winnerName}</div>
                {entry.workName ? <div className="truncate text-sm text-muted-foreground">{entry.workName}</div> : null}
                {entry.journeyHref ? <Link href={entry.journeyHref} className="mt-1 block text-xs text-primary hover:underline">查看完整赛事</Link> : null}
                {entry.posterSource ? <div className="mt-1 text-xs text-muted-foreground">{entry.posterSource === "manual" ? "手动海报" : "赛事海报"}</div> : null}
                {entry.posterWarning ? <div className="mt-1 text-xs text-[#A64545]">{entry.posterWarning}</div> : null}
                {entry.issues.length ? (
                  <div className="mt-1 text-xs text-[#A64545]">未公开 · {entry.issues.join("；")}</div>
                ) : <div className="mt-1 text-xs text-[#376B4A]">已公开</div>}
              </div>
              <div className="col-span-2 flex flex-wrap justify-end gap-1 border-t border-[#EED8AA]/60 pt-2 sm:col-span-1 sm:border-0 sm:pt-0">
                <Button type="button" variant="ghost" size="icon" onClick={() => moveEntry(index, -1)} disabled={index === 0} aria-label="上移">
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => moveEntry(index, 1)} disabled={index === orderedEntries.length - 1} aria-label="下移">
                  <ArrowDown />
                </Button>
                <Button type="button" variant="view" size="icon" onClick={() => setPreviewUrl(entry.posterUrl)} disabled={!entry.posterUrl} aria-label="预览海报">
                  <Eye />
                </Button>
                <Button type="button" variant="ghost" size="icon" onClick={() => editEntry(entry)} aria-label="编辑">
                  <Pencil />
                </Button>
                <Button type="button" variant="destructive" size="icon" onClick={() => deleteEntry(entry)} disabled={pending} aria-label="删除">
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-[#E3C98F] px-6 py-14 text-center text-muted-foreground">
          暂无冠军殿堂条目，点击“新增条目”选择最终排名。
        </div>
      )}

      <Dialog open={Boolean(editor)} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editor?.entryId ? "编辑冠军殿堂条目" : "新增冠军殿堂条目"}</DialogTitle>
            <DialogDescription>选择最终排名，核实作品及海报。满足展示条件后自动公开。</DialogDescription>
          </DialogHeader>
          {editor ? (
            <form className="grid min-w-0 grid-cols-1 gap-4" onSubmit={submitEditor}>
              <div className="grid gap-2">
                <Label htmlFor="hall-result">关联最终排名</Label>
                <select id="hall-result" name="resultId" required value={editor.resultId}
                  onChange={event => {
                    const resultId = event.target.value;
                    setEditor(current => current ? {
                      ...current,
                      resultId,
                      titleOverride: current.resultId ? "" : current.titleOverride,
                      workName: current.resultId ? "" : current.workName,
                      championCommentary: current.resultId ? "" : current.championCommentary,
                      historicalJourney: current.resultId ? [] : current.historicalJourney,
                      useResultPoster: current.resultId ? true : current.useResultPoster,
                      hasNewPoster: false,
                    } : current);
                  }}
                  className="h-10 w-full min-w-0 rounded-xl border border-input bg-[#FFFCF4]/80 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                  <option value="">请选择最终排名</option>
                  {results.map(result => {
                    const duplicate = linkedEntries.has(result.result_id) && linkedEntries.get(result.result_id) !== editor.entryId;
                    const issues = result.result_id === editor.resultId ? editorIssues
                      : hallOfFameIssues(result, { workName: "", hasManualPoster: false, reviewedCharacterId: null });
                    return <option key={result.result_id} value={result.result_id} disabled={duplicate}>
                      {result.result_title}{duplicate ? "（已收录）" : issues.length ? `（${issues.join("；")}）` : ""}
                    </option>;
                  })}
                </select>
              </div>
              {selectedResult ? (
                <div className="rounded-xl border bg-muted/35 p-3 text-sm">
                  <div className="text-xs text-muted-foreground">冠军</div>
                  <CharacterName name={selectedResult.winner_name ?? "尚未确定"} characterId={selectedResult.character_id} className="font-semibold" />
                  {resultDestinationHref(selectedResult.page_slug, selectedResult.homepage_group_id) ? (
                    <Link href={resultDestinationHref(selectedResult.page_slug, selectedResult.homepage_group_id)!} className="mt-1 block text-xs text-primary hover:underline">查看完整赛事</Link>
                  ) : <div className="mt-1 text-xs text-muted-foreground">暂无公开的赛事结果入口</div>}
                </div>
              ) : null}
              <div className="grid gap-2">
                <Label htmlFor="hall-event-title">赛事标题（可选覆盖）</Label>
                <Input id="hall-event-title" name="titleOverride" maxLength={160} value={editor.titleOverride}
                  placeholder={selectedResult?.result_title ?? "使用最终排名标题"}
                  onChange={event => setEditor({ ...editor, titleOverride: event.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="hall-work">作品名称</Label>
                <Input id="hall-work" name="workName" maxLength={200} value={editor.workName} list="hall-work-options"
                  onChange={event => setEditor({ ...editor, workName: event.target.value })}
                  placeholder="选择角色作品或手动填写" />
                <datalist id="hall-work-options">
                  {selectedResult?.work_names.map((work, index) => <option key={`${work}-${index}`} value={work} />)}
                </datalist>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="hall-commentary">夺冠评述</Label>
                <Textarea id="hall-commentary" name="championCommentary" maxLength={2000} rows={4}
                  value={editor.championCommentary} onChange={event => setEditor({ ...editor, championCommentary: event.target.value })}
                  placeholder="填写本届夺冠评述（可选）" />
              </div>
              {selectedResult && (
                <section className="space-y-3 rounded-xl border p-3">
                  <h3 className="font-medium">夺冠历程</h3>
                  {selectedResult.tournament_id ? (
                    <p className="text-sm text-muted-foreground">自动展示本届已公开的比赛成绩。</p>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground">按比赛发生顺序填写，公开页倒序展示。多人比赛可将对手留空。</p>
                      {editor.historicalJourney.map((row, index) => (
                        <div key={index} className="space-y-2 rounded-lg border p-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium">第 {index + 1} 场</span>
                            <div className="flex gap-1">
                              <ReorderButtons index={index} count={editor.historicalJourney.length} label={`第${index + 1}场比赛`}
                                onMove={offset => setEditor(current => current ? { ...current, historicalJourney: moveItem(current.historicalJourney, index, offset) } : current)} />
                              <Button type="button" variant="outline" size="icon" aria-label={`移除第${index + 1}场比赛`}
                                onClick={() => setEditor(current => current ? { ...current, historicalJourney: current.historicalJourney.filter((_, position) => position !== index) } : current)}><Trash2 className="size-4 text-destructive" /></Button>
                            </div>
                          </div>
                          <Input aria-label={`第${index + 1}场比赛阶段`} required maxLength={160} value={row.stage} placeholder="比赛阶段（例如：决赛）" onChange={event => updateJourneyRow(index, { stage: event.target.value })} />
                          <div className="grid gap-2">
                            <NominationCharacterAutocomplete label={`第 ${index + 1} 场对手（可选）`} text={row.opponent}
                              onTextChange={text => updateJourneyRow(index, { opponent: text, opponentCharacterId: null })}
                              onSelect={character => updateJourneyRow(index, { opponent: character.name, opponentCharacterId: character.id })} />
                            <Input aria-label={`第${index + 1}场比分`} required maxLength={100} value={row.score} placeholder="比分 / 得分、名次" onChange={event => updateJourneyRow(index, { score: event.target.value })} />
                          </div>
                        </div>
                      ))}
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditor(current => current ? { ...current, historicalJourney: [...current.historicalJourney, { stage: "", opponent: "", opponentCharacterId: null, score: "" }] } : current)}><Plus className="size-4" />添加比赛</Button>
                    </>
                  )}
                </section>
              )}
              <div className="grid gap-2">
                <Label htmlFor="hall-poster-source">海报来源</Label>
                <select id="hall-poster-source" value={editor.useResultPoster ? "result" : "manual"}
                  onChange={event => setEditor({ ...editor, useResultPoster: event.target.value === "result", hasNewPoster: false })}
                  className="h-10 w-full min-w-0 rounded-xl border border-input bg-[#FFFCF4]/80 px-3 text-sm">
                  <option value="result">使用最终排名赛事海报</option>
                  <option value="manual">手动上传海报</option>
                </select>
                {currentPosterUrl && !editor.hasNewPoster ? (
                  <button type="button" onClick={() => setPreviewUrl(currentPosterUrl)} className="mx-auto overflow-hidden rounded-xl border border-[#EED8AA]">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Show the current effective poster. */}
                    <img src={currentPosterUrl} alt="当前海报预览" className="h-40 w-[7.5rem] object-cover" />
                  </button>
                ) : null}
                {!editor.useResultPoster ? (
                  <>
                    <Input key={editor.resultId} id="hall-poster" name="poster" type="file" accept="image/jpeg,image/png,image/webp"
                      onChange={event => setEditor({ ...editor, hasNewPoster: Boolean(event.target.files?.length) })} />
                    <p className="text-xs text-muted-foreground">JPEG、PNG 或 WebP，最大 20 MB，自动生成缩略图。</p>
                  </>
                ) : null}
              </div>
              {editedEntry?.issues.some(issue => issue.includes("核实")) && selectedResult?.character_id ? (
                <p className="rounded-xl bg-[#FBE4E3] p-3 text-sm text-[#A64545]">冠军已变更或尚未核实，请重新检查作品、海报及夺冠资料。保存即确认当前冠军。</p>
              ) : null}
              {editorIssues.length ? (
                <div className="rounded-xl bg-[#FFF0D7] p-3 text-sm text-[#A65327]">
                  <div className="font-semibold">当前无法公开展示</div>
                  <ul className="mt-1 list-disc space-y-1 pl-5">{editorIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>
                </div>
              ) : <p className="text-sm text-[#376B4A]">保存后可公开展示。</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setEditor(null)}>取消</Button>
                <LoadingButton type="submit" loading={submitting} loadingText="保存中...">保存</LoadingButton>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(previewUrl)} onOpenChange={(open) => !open && setPreviewUrl(null)}>
        <DialogContent aria-describedby={undefined} className="flex h-[calc(100dvh-2rem)] max-w-6xl items-center justify-center overflow-hidden border-0 bg-[#211711]/95 p-3 sm:p-5">
          <DialogTitle className="sr-only">预览海报</DialogTitle>
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- Fullscreen preview must preserve the original poster resolution.
            <img src={previewUrl} alt="海报预览" className="max-h-full max-w-full object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
