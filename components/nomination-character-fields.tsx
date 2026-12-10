"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { CharacterSearchDialog } from "@/components/character-search-dialog";
import { ImageCropUpload } from "@/components/image-crop-upload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoteImage } from "@/components/vote-image";
import type { CharacterSearchItem } from "@/lib/character-search/types";
import { getPublicImageUrl } from "@/lib/image/image-url";
import type { NominationDraftImage } from "@/lib/nomination-drafts";
import type { Character } from "@/lib/types";
import type { NominationCharacterSelection } from "@/lib/validation/nomination-character";

type CatalogItem = Pick<Character, "id" | "name_zh" | "name_original" | "avatar_path" | "metadata">;
type Existing = Extract<NominationCharacterSelection, { kind: "existing" }>;

export function SiteCharacterPicker({ initialQuery = "", onClose, onSelect, onExternal }: {
  initialQuery?: string;
  onClose: () => void;
  onSelect: (selection: Existing) => void;
  onExternal?: (query: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState(initialQuery.slice(0, 100));
  const [state, setState] = useState<{ items: CatalogItem[]; hasMore: boolean; query: string; page: number }>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function search(page = 1) {
    const keyword = (page > 1 ? state?.query : query)?.trim();
    if (!keyword) { setError("请输入角色名。"); return; }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    if (page === 1) setState(undefined);
    try {
      const params = new URLSearchParams({ q: keyword, page: String(page) });
      const response = await fetch(`/api/characters/catalog?${params}`, { signal: controller.signal });
      if (!response.ok) throw new Error("本站角色搜索失败，请稍后重试。");
      const data: { items: CatalogItem[]; hasMore: boolean } = await response.json();
      if (!controller.signal.aborted) {
        setState(previous => ({
          ...data, query: keyword, page,
          items: page > 1 ? [...(previous?.items ?? []), ...data.items] : data.items,
        }));
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "本站角色搜索失败。");
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>搜索本站角色</DialogTitle>
          <DialogDescription>可按中文名、原作名称或翻译变体搜索。</DialogDescription>
        </DialogHeader>
        <Label htmlFor={id}>角色名称</Label>
        <div className="flex gap-2">
          <Input id={id} value={query} maxLength={100} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); void search(); }
            }} />
          <Button type="button" onClick={() => void search()} disabled={loading}>{loading ? "搜索中…" : "搜索"}</Button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {state?.items.length === 0 && <p className="text-sm text-muted-foreground">未找到本站角色。</p>}
        {state && state.items.length > 0 && (
          <ul className="max-h-72 divide-y overflow-y-auto">
            {state.items.map(item => {
              const avatar = getPublicImageUrl(item.avatar_path);
              return (
                <li key={item.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-muted"
                    onClick={() => {
                      onSelect({ kind: "existing", id: item.id, name: item.name_zh, avatarPath: item.avatar_path });
                      onClose();
                    }}>
                    {avatar && <VoteImage src={avatar} alt="" width={40} height={40} maxWidth={128}
                      sizes="40px" className="size-10 shrink-0 rounded object-cover" />}
                    <div className="min-w-0">
                      <p className="font-medium">{item.name_zh}</p>
                      <p className="text-sm text-muted-foreground">{item.metadata.works.map(work => work.name).join("、")}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {state?.hasMore && <Button type="button" variant="outline" disabled={loading}
            onClick={() => void search(state.page + 1)}>加载更多</Button>}
          {onExternal && <Button type="button" variant="outline" onClick={() => onExternal(query)}>搜索外部来源</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NominationCharacterFields({ value, onChange, candidateName = "", disabled, onExternalImage }: {
  value: NominationCharacterSelection | null;
  onChange: (value: NominationCharacterSelection | null, name?: string) => void;
  candidateName?: string;
  disabled?: boolean;
  onExternalImage?: (item: CharacterSearchItem | null) => void;
}) {
  const [picker, setPicker] = useState<"site" | "external" | null>(null);
  const [query, setQuery] = useState("");
  const worksId = useId();
  const proposal = value?.kind === "new" ? value : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => {
          setQuery(candidateName); setPicker("site");
        }}><Search className="size-4" />选择角色</Button>
        {(value?.kind === "existing" || proposal?.refs.length) ? (
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => {
            onChange({ kind: "new", works: [], refs: [] });
            onExternalImage?.(null);
          }}>改为手填</Button>
        ) : null}
      </div>
      {value?.kind === "existing" && <p className="text-sm text-muted-foreground">已选择本站角色 {value.name}</p>}
      {proposal?.refs.map(ref => (
        <p key={`${ref.provider}:${ref.external_id}`} className="text-sm text-muted-foreground">
          来源 {ref.provider} · {ref.external_id}
        </p>
      ))}
      {value?.kind !== "existing" && (
        <div className="space-y-2">
          <Label htmlFor={worksId}>所属作品（每行一个）</Label>
          <Textarea id={worksId} rows={2} key={proposal?.refs.map(ref => ref.external_id).join(",") ?? ""}
            placeholder="新角色建档前须确认至少一个所属作品"
            defaultValue={proposal?.works.map(work => work.name).join("\n") ?? ""}
            onChange={event => onChange({
              kind: "new",
              refs: proposal?.refs ?? [],
              name_original: proposal?.name_original,
              works: event.target.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean).map(name => ({ name })),
            })} disabled={disabled} />
        </div>
      )}
      {picker === "site" && <SiteCharacterPicker initialQuery={query} onClose={() => setPicker(null)}
        onSelect={selection => { onChange(selection, selection.name); onExternalImage?.(null); }}
        onExternal={value => { setQuery(value); setPicker("external"); }} />}
      {picker === "external" && <CharacterSearchDialog initialQuery={query} forNomination onClose={() => setPicker(null)}
        onSelect={async item => {
          onChange({ kind: "new", name_original: item.originalName || undefined,
            works: item.works.map(name => ({ name })), refs: [{ provider: item.source, external_id: item.id }] }, item.name);
          onExternalImage?.(item);
        }} />}
    </div>
  );
}

export function NominationCharacterFormField({ initial = null, uploadPath }: {
  initial?: NominationCharacterSelection | null;
  uploadPath?: string;
}) {
  const [selection, setSelection] = useState(initial);
  const [image, setImage] = useState<NominationDraftImage | null>(null);
  const [source, setSource] = useState<CharacterSearchItem | null>(null);
  return <div className="space-y-3">
    <input type="hidden" name="characterSelection" value={JSON.stringify(selection)} />
    <NominationCharacterFields value={selection} onChange={setSelection} onExternalImage={setSource} />
    {uploadPath && <ImageCropUpload mode="candidate-image" storagePath={uploadPath} value={image ?? undefined}
      hideExternalSearch externalCharacter={source ?? undefined}
      onUploaded={({ imagePath, imageWidth, imageHeight, imageSize }) =>
        setImage({ imagePath, imageWidth, imageHeight, imageSize })} />}
    {uploadPath && image && Object.entries(image).map(([key, value]) =>
      <input key={key} type="hidden" name={key} value={value} />)}
  </div>;
}
