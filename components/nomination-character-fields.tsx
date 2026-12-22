"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { CharacterSearchDialog } from "@/components/character-search-dialog";
import { DisplayWorksEditor } from "@/components/display-works-editor";
import { normalizeDisplayWorks } from "@/lib/character-display-works";
import { CharacterNamedReferencePicker } from "@/components/character-named-reference-picker";
import { CharacterName } from "@/components/character-name";
import { ImageCropUpload } from "@/components/image-crop-upload";
import { CatalogCharacterDetails, NominationCharacterAutocomplete, readCharacterCatalog, type CatalogItem } from "@/components/nomination-character-autocomplete";
import { NominationSourcePicker } from "@/components/nomination-source-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CHARACTER_SOURCES, type VndbVoiceActor } from "@/lib/character-search/types";
import type { NominationDraftImage } from "@/lib/nomination-drafts";
import { mergeNominationSourceIds, nominationSourceInputs, readNominationSourceId, type ContestCharacterPolicy, type NominationCharacterSelection } from "@/lib/validation/nomination-character";

type Existing = Extract<NominationCharacterSelection, { kind: "existing" }>;

export function SiteCharacterPicker({ initialQuery = "", onClose, onSelect, withSources = false }: {
  initialQuery?: string;
  onClose: () => void;
  onSelect: (selection: Existing) => void;
  withSources?: boolean;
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
      const data = await readCharacterCatalog(keyword, page, controller.signal, withSources);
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
            {state.items.map(item => (
              <li key={item.id}>
                  <button type="button" className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-muted"
                    onClick={() => {
                      onSelect({ kind: "existing", id: item.id, name: item.name_zh, avatarPath: item.avatar_path });
                      onClose();
                    }}>
                    <CatalogCharacterDetails item={item} />
                  </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {state?.hasMore && <Button type="button" variant="outline" disabled={loading}
            onClick={() => void search(state.page + 1)}>加载更多</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NominationCharacterFields({ value, onChange, candidateName = "", disabled, onSelectExisting, requireSource = true }: {
  value: NominationCharacterSelection | null;
  onChange: (value: NominationCharacterSelection | null, name?: string) => void;
  candidateName?: string;
  disabled?: boolean;
  onSelectExisting?: (selection: Existing) => void;
  requireSource?: boolean;
}) {
  const [searchText, setSearchText] = useState<string | null>(null);
  const [externalQuery, setExternalQuery] = useState<string | null>(null);
  const [variantsInput, setVariantsInput] = useState<string | null>(null);
  const [voiceRequest, setVoiceRequest] = useState<{ id: string }>();
  const [voiceResult, setVoiceResult] = useState<{ request: { id: string }; failed: boolean }>();
  const nameId = useId();
  const sourcesId = useId();
  const proposal = value?.kind === "new" ? value : null;
  const sources = nominationSourceInputs(proposal);
  const newCharacter = proposal ?? { kind: "new" as const, works: [], refs: [] };
  const characterQuery = searchText ?? (value?.kind === "existing" ? value.name : proposal?.name_zh || candidateName).slice(0, 100);
  const vndbId = readNominationSourceId("vndb", sources.vndb ?? "");
  const activeVoiceRequest = voiceRequest?.id === vndbId ? voiceRequest : undefined;

  const applyVoiceActors = useEffectEvent((id: string, items: VndbVoiceActor[]) => {
    if (!proposal || id !== vndbId || !items.length) return;
    const voice_actors = [...(proposal.voice_actors ?? [])];
    let changed = false;
    for (const actor of items) {
      if (voice_actors.some(voice => voice.vndb_id === actor.vndb_id)) continue;
      const manual = voice_actors.findIndex(voice => !voice.vndb_id && voice.name.trim() === actor.name);
      if (manual !== -1) voice_actors[manual] = { ...voice_actors[manual], vndb_id: actor.vndb_id };
      else if (voice_actors.length < 30) voice_actors.push(actor);
      else continue;
      changed = true;
    }
    if (changed) onChange({ ...proposal, voice_actors });
  });

  useEffect(() => {
    if (!activeVoiceRequest) return;
    const controller = new AbortController();
    async function importVoiceActors(request: { id: string }) {
      try {
        const params = new URLSearchParams({ id: request.id });
        const response = await fetch(`/api/characters/vndb-voice-actors?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("VNDB voice actor lookup failed");
        const { items } = await response.json() as { items: VndbVoiceActor[] };
        if (controller.signal.aborted) return;
        applyVoiceActors(request.id, items);
        setVoiceResult({ request, failed: false });
      } catch {
        if (!controller.signal.aborted) setVoiceResult({ request, failed: true });
      }
    }
    void importVoiceActors(activeVoiceRequest);
    return () => controller.abort();
  }, [activeVoiceRequest]);

  return (
    <div className="space-y-3">
      <NominationCharacterAutocomplete
        text={characterQuery}
        disabled={disabled}
        onTextChange={text => {
          setSearchText(text);
          if (value?.kind === "existing" && text !== value.name) {
            onChange(null);
          }
        }}
        onSelect={selection => {
          if (onSelectExisting) { onSelectExisting(selection); return; }
          setSearchText(null);
          setVariantsInput(null);
          onChange(selection, selection.name);
        }}
        onExternal={setExternalQuery}
      />
      {value?.kind === "existing" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">已选择本站角色 <CharacterName name={value.name} characterId={value.id} /></p>
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => {
            setSearchText(null);
            setVariantsInput(null);
            onChange(null);
          }}>改为手填</Button>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={nameId}>中文主显示名</Label>
              <Input id={nameId} value={proposal?.name_zh ?? candidateName} maxLength={300} required disabled={disabled}
                onChange={event => onChange({ ...newCharacter, name_zh: event.target.value })}
                onBlur={event => {
                  const name = event.target.value.trim();
                  if (!candidateName && name) onChange({ ...newCharacter, name_zh: name }, name);
                }} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${nameId}-original`}>原名</Label>
              <Input id={`${nameId}-original`} value={proposal?.name_original ?? ""} maxLength={300} disabled={disabled}
                onChange={event => onChange({ ...newCharacter, name_original: event.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${nameId}-variants`}>翻译变体（每行一个）</Label>
            <Textarea id={`${nameId}-variants`} rows={2} disabled={disabled}
              value={variantsInput ?? proposal?.name_variants?.join("\n") ?? ""}
              onChange={event => {
                const text = event.target.value;
                setVariantsInput(text);
                onChange({ ...newCharacter, name_variants: [...new Set(text.split(/\r?\n/).map(name => name.trim()).filter(Boolean))] });
              }} />
          </div>
          <CharacterNamedReferencePicker kind="work" values={normalizeDisplayWorks(newCharacter).works} disabled={disabled}
            onChange={works => onChange({ ...newCharacter, works })} />
          <DisplayWorksEditor value={newCharacter} disabled={disabled}
            onChange={config => onChange({ ...newCharacter, ...config })} />
          <CharacterNamedReferencePicker kind="voice" values={newCharacter.voice_actors ?? []} disabled={disabled}
            onChange={voice_actors => onChange({ ...newCharacter, voice_actors })} />
          {activeVoiceRequest && (voiceResult?.request !== activeVoiceRequest || voiceResult.failed) && (
            <p role="status" className="text-xs text-muted-foreground">
              {voiceResult?.request === activeVoiceRequest ? "暂时无法获取 VNDB 配音资料，可手工填写。" : "正在获取 VNDB 配音资料…"}
            </p>
          )}
          <fieldset className="space-y-2" disabled={disabled} aria-describedby={`${sourcesId}-hint`}>
            <legend className="text-sm font-medium">角色来源</legend>
            <p id={`${sourcesId}-hint`} className="text-xs text-muted-foreground">
              {requireSource ? "至少填写一个来源。能查到的话，建议补齐三个来源。" : "能查到的话，建议补齐三个来源。"}
            </p>
            <div className="space-y-3">
              {CHARACTER_SOURCES.map(provider => (
                <NominationSourcePicker key={provider} provider={provider} value={sources[provider] ?? ""}
                  defaultQuery={characterQuery} disabled={disabled}
                  onChange={value => {
                    if (provider === "vndb") {
                      const id = readNominationSourceId(provider, value);
                      if (id !== vndbId) setVoiceRequest(id ? { id } : undefined);
                    }
                    onChange({ ...newCharacter, source_inputs: { ...sources, [provider]: value } });
                  }} />
              ))}
            </div>
          </fieldset>
        </>
      )}
      {externalQuery !== null && <CharacterSearchDialog initialQuery={externalQuery} forNomination onClose={() => setExternalQuery(null)}
        onSelect={async item => {
          const next = mergeNominationSourceIds(item.source, sources[item.source] ?? "", [item.id]);
          if (item.source === "vndb") setVoiceRequest({ id: item.id });
          const works = [...newCharacter.works];
          for (const name of item.works) {
            const vndb_id = item.workRefs?.find(work => work.name === name)?.vndb_id;
            const existing = works.findIndex(work => work.name === name);
            if (existing === -1 && works.length < 30) works.push({ name, vndb_id });
            else if (existing >= 0 && vndb_id && !works[existing].vndb_id) works[existing] = { ...works[existing], name, vndb_id };
          }
          const name_zh = newCharacter.name_zh || candidateName || item.name;
          if (!candidateName && !newCharacter.name_zh) setSearchText(name_zh.slice(0, 100));
          onChange({ ...newCharacter, name_zh, name_original: newCharacter.name_original || item.nativeName || item.originalName || undefined, works,
            source_inputs: { ...sources, [item.source]: next } }, candidateName ? undefined : name_zh);
        }} />}
    </div>
  );
}

export function StandaloneCharacterField({ value, onChange, required, disabled }: {
  value: NominationCharacterSelection | null;
  onChange: (value: Existing | null, name?: string) => void;
  required: boolean;
  disabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");
  if (value?.kind === "existing") return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>已关联本站角色 <CharacterName name={value.name} characterId={value.id} /></p>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => {
        setText("");
        onChange(null);
      }}>移除关联</Button>
    </div>
  );
  if (!required && !expanded) return (
    <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setExpanded(true)}>
      关联已有本站角色（选填）
    </Button>
  );
  return (
    <div className="space-y-2">
      {required && <p className="text-sm text-muted-foreground">必填。请选择已有外部来源的本站角色。</p>}
      <NominationCharacterAutocomplete text={text} disabled={disabled} withSources={required}
        onTextChange={setText} onSelect={selection => { setExpanded(false); onChange(selection, selection.name); }} />
      {!required && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setExpanded(false)}>取消关联</Button>}
    </div>
  );
}

export function NominationCharacterFormField({ initial = null, uploadPath, candidateName, requireSource = true, policy = "formal" }: {
  initial?: NominationCharacterSelection | null;
  uploadPath?: string;
  candidateName?: string;
  requireSource?: boolean;
  policy?: ContestCharacterPolicy;
}) {
  const [selection, setSelection] = useState(policy !== "formal" && initial?.kind === "new" ? null : initial);
  const [image, setImage] = useState<NominationDraftImage | null>(null);
  return <div className="space-y-3">
    <input type="hidden" name="characterSelection" value={JSON.stringify(selection)} />
    {policy === "formal" ? <NominationCharacterFields value={selection} onChange={setSelection}
      candidateName={candidateName} requireSource={requireSource} />
      : <StandaloneCharacterField value={selection} onChange={setSelection} required={policy === "required"} />}
    {uploadPath && <ImageCropUpload mode="candidate-image" storagePath={uploadPath} value={image ?? undefined}
      characterSearchQuery={selection?.kind === "new" ? selection.name_zh || candidateName : candidateName} allowSourceSearch={policy === "formal"}
      onUploaded={({ imagePath, imageWidth, imageHeight, imageSize }) =>
        setImage({ imagePath, imageWidth, imageHeight, imageSize })} />}
    {uploadPath && image && Object.entries(image).map(([key, value]) =>
      <input key={key} type="hidden" name={key} value={value} />)}
  </div>;
}
