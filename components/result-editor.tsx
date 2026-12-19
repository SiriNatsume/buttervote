"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormSubmitButton } from "@/components/form-submit-button";
import { ImageCropUpload } from "@/components/image-crop-upload";
import { ResultDisplayGroupsEditor } from "@/components/result-display-groups-editor";
import { ResultStandings } from "@/components/result-standings";
import { SiteCharacterPicker } from "@/components/nomination-character-fields";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveResultAction, setResultPublicationAction } from "@/lib/actions/result-actions";
import { resultDestinationHref, type AdminResultDetail } from "@/lib/competition-results";
import { resultImageHref } from "@/lib/result-image";

type EditorRow = {
  identity: string;
  name: string;
  characterName: string | null;
  from?: number;
  to?: number;
  stage: string | null;
  displayName: string | null;
};

export function ResultEditor({ result, pages }: {
  result: AdminResultDetail;
  pages: Array<{ id: string; title: string; visibility: string }>;
}) {
  const router = useRouter();
  const historical = result.tournament_id === null;
  const [rows, setRows] = useState<EditorRow[]>(result.placements.map(row => ({
    identity: (historical ? row.character_id : row.tournament_entry_id)!,
    name: row.name,
    characterName: row.character_name,
    from: row.rank_from,
    to: row.rank_to,
    stage: row.finish_stage,
    displayName: row.display_name,
  })));
  const [dirty, setDirty] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const [cropBusy, setCropBusy] = useState(false);
  const [removingImage, setRemovingImage] = useState(false);
  const imageBusy = cropBusy || removingImage;
  const published = result.status === "published";
  const imageUrl = resultImageHref(result.id, result.revision);
  const publicHref = resultDestinationHref(result.page?.visibility === "public" ? result.page.slug : null, result.homepage_group_id);

  async function changeImage(image?: Blob) {
    const body = new FormData();
    body.set("revision", String(result.revision));
    if (image) body.set("file", image, "result.jpg");
    const response = await fetch(imageUrl, { method: image ? "POST" : "DELETE", body });
    const data = await response.json().catch(() => null) as { url?: string; error?: string } | null;
    if (!response.ok || (image && !data?.url)) {
      throw new Error(data?.error ?? "保存赛事图片失败，请稍后重试。");
    }
    router.refresh();
    return data?.url ?? "";
  }

  async function removeImage() {
    setRemovingImage(true);
    try {
      await changeImage();
      toast.success("赛事图片已移除。");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "移除赛事图片失败，请稍后重试。");
    } finally {
      setRemovingImage(false);
    }
  }

  async function copyResultReference() {
    try {
      await navigator.clipboard.writeText("```result\n" + result.id + "\n```");
      toast.success("Markdown 引用已复制。");
    } catch {
      toast.error("复制失败，请稍后重试。");
    }
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby="result-image-title">
        <h2 id="result-image-title" className="text-lg font-semibold">赛事图片</h2>
        <div className="w-full max-w-48 space-y-2">
          <ImageCropUpload
            mode="result-poster"
            currentUrl={result.has_image ? imageUrl : null}
            saveImage={changeImage}
            onBusyChange={setCropBusy}
            disabled={dirty || removingImage}
          />
          {result.has_image && (
            <Button type="button" size="sm" variant="ghost" disabled={dirty || imageBusy} onClick={removeImage}>
              移除图片
            </Button>
          )}
        </div>
      </section>

      <TransitionActionForm action={saveResultAction} className="space-y-4">
        <input type="hidden" name="id" value={result.id} />
        <input type="hidden" name="revision" value={result.revision} />
        <input type="hidden" name="kind" value={historical ? "historical" : "tournament"} />
        <fieldset className="min-w-0 space-y-4" disabled={imageBusy} onChange={() => setDirty(true)}>
          <div className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-2">
              <Label htmlFor="result-title">标题</Label>
              <Input id="result-title" name="title" defaultValue={result.title} maxLength={160} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="result-date">赛事日期</Label>
              <Input id="result-date" name="eventDate" type="date" defaultValue={result.event_date ?? ""} />
            </div>
            {historical && (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="result-page">关联 Markdown 结果页</Label>
                <select id="result-page" name="pageId" defaultValue={result.page?.id ?? ""}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">无关联页面</option>
                  {pages.map(page => (
                    <option key={page.id} value={page.id}>
                      {page.title}{page.visibility !== "public" ? "（私有）" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <ResultDisplayGroupsEditor initialGroups={result.display_groups} onChange={() => setDirty(true)} />

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">最终排名</h2>
              {historical && <Button type="button" variant="outline" onClick={() => setPicking(true)}>添加角色</Button>}
            </div>
            {pickerError && <p role="alert" className="text-sm text-destructive">{pickerError}</p>}
            {rows.length === 0 ? <p className="text-sm text-muted-foreground">尚无名次明细。</p> : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead className="border-b bg-muted/40">
                    <tr>
                      <th className="p-3" scope="col">角色</th>
                      <th className="w-24 p-3" scope="col">起始名次</th>
                      <th className="w-24 p-3" scope="col">结束名次</th>
                      <th className="p-3" scope="col">止步阶段</th>
                      {historical && <th className="p-3" scope="col">历史展示名</th>}
                      {historical && <th className="p-3" scope="col">操作</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map(row => (
                      <tr key={row.identity}>
                        <th className="p-3 font-medium" scope="row">
                          <input type="hidden" name="placement" value={row.identity} />
                          {row.characterName ?? row.name}
                        </th>
                        <td className="p-2">
                          <Input name={`from:${row.identity}`} aria-label={`${row.name}的起始名次`}
                            type="number" min={1} step={1} defaultValue={row.from} required />
                        </td>
                        <td className="p-2">
                          <Input name={`to:${row.identity}`} aria-label={`${row.name}的结束名次`}
                            type="number" min={1} step={1} defaultValue={row.to} required />
                        </td>
                        <td className="p-2">
                          <Input name={`stage:${row.identity}`} aria-label={`${row.name}的止步阶段`}
                            defaultValue={row.stage ?? ""} maxLength={80} />
                        </td>
                        {historical && (
                          <>
                            <td className="p-2">
                              <Input name={`name:${row.identity}`} aria-label={`${row.name}的历史展示名`}
                                defaultValue={row.displayName ?? ""} maxLength={160} />
                            </td>
                            <td className="p-2">
                              <Button type="button" size="sm" variant="ghost" aria-label={`移除${row.name}`}
                                onClick={() => {
                                  setRows(rows.filter(value => value.identity !== row.identity));
                                  setPickerError("");
                                  setDirty(true);
                                }}>移除</Button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </fieldset>
        <FormSubmitButton disabled={imageBusy}>{published ? "保存更正" : "保存草稿"}</FormSubmitButton>
      </TransitionActionForm>

      <div className="flex flex-wrap items-center gap-3">
        <TransitionActionForm action={setResultPublicationAction}>
          <input type="hidden" name="id" value={result.id} />
          <input type="hidden" name="revision" value={result.revision} />
          <input type="hidden" name="publication" value={published ? "withdraw" : "publish"} />
          <FormSubmitButton variant={published ? "outline" : "default"} disabled={dirty || imageBusy || rows.length === 0}>
            {published ? "撤回公开" : "发布榜单"}
          </FormSubmitButton>
        </TransitionActionForm>
        {dirty && <span className="text-sm text-muted-foreground">请先保存编辑。</span>}
        {published && publicHref && <Button asChild variant="outline"><Link href={publicHref}>打开公开结果</Link></Button>}
        <Button type="button" variant="outline" onClick={copyResultReference}>复制 Markdown 引用</Button>
      </div>

      {result.placements.length > 0 && (
        <details className="rounded-xl border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-medium">预览已保存的名次</summary>
          <div className="mt-3"><ResultStandings result={result} /></div>
        </details>
      )}
      {picking && (
        <SiteCharacterPicker onClose={() => setPicking(false)} onSelect={selected => {
          if (rows.some(row => row.identity === selected.id)) {
            setPickerError(`${selected.name}已在本榜单中。`);
            return;
          }
          setRows([...rows, {
            identity: selected.id, name: selected.name, characterName: selected.name, stage: null, displayName: null,
          }]);
          setPickerError("");
          setDirty(true);
        }} />
      )}
    </div>
  );
}
