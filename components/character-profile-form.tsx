"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FormStatusFieldset } from "@/components/form-status-fieldset";
import { FormSubmitButton } from "@/components/form-submit-button";
import { ImageCropUpload } from "@/components/image-crop-upload";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateCharacterProfile } from "@/lib/actions/character-actions";
import { CHARACTER_SOURCES, CHARACTER_SOURCE_LABELS } from "@/lib/character-search/types";
import type { Character, CharacterExternalRef } from "@/lib/types";

type NamedReference = { name: string; vndb_id?: string };
type CharacterFormValue = Pick<Character,
  "id" | "name_zh" | "name_original" | "name_variants" | "avatar_path" | "metadata" | "updated_at"
> & { character_external_refs: Pick<CharacterExternalRef, "provider" | "external_id">[] };

function NamedReferences({ field, title, idLabel, initial }: {
  field: "work" | "voice";
  title: string;
  idLabel: string;
  initial: NamedReference[];
}) {
  const [rows, setRows] = useState(() => initial.map((value, i) => ({ key: String(i), value })));

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{title}</h2>
      {rows.map(({ key, value }, i) => (
        <div key={key} className="grid grid-cols-[minmax(0,2fr)_minmax(5rem,1fr)_auto] gap-2">
          <Input name={`${field}-name`} defaultValue={value.name} aria-label={`${title} ${i + 1} 名称`} placeholder="名称" />
          <Input name={`${field}-id`} defaultValue={value.vndb_id} aria-label={`${title} ${i + 1} ${idLabel}`} placeholder={idLabel} />
          <Button type="button" size="icon" variant="ghost" aria-label={`移除${title} ${i + 1}`}
            onClick={() => setRows(current => current.filter(row => row.key !== key))}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline"
        onClick={() => setRows(current => [...current, { key: crypto.randomUUID(), value: { name: "" } }])}>
        <Plus className="size-4" /> 添加{title}
      </Button>
    </section>
  );
}

export function CharacterProfileForm({ character, uploadPath }: {
  character: CharacterFormValue;
  uploadPath: string;
}) {
  const [avatarPath, setAvatarPath] = useState(character.avatar_path);
  const [isUploading, setIsUploading] = useState(false);

  return (
    <TransitionActionForm action={updateCharacterProfile}>
      <FormStatusFieldset className="grid gap-6 lg:grid-cols-[12rem_1fr]">
        <input type="hidden" name="id" value={character.id} />
        <input type="hidden" name="updatedAt" value={character.updated_at} />
        <input type="hidden" name="avatar_path" value={avatarPath ?? ""} />
        <div className="max-w-48 space-y-2">
          <h2 className="font-semibold">头像</h2>
          <ImageCropUpload key={avatarPath ? "with-avatar" : "without-avatar"} mode="character-avatar"
            storagePath={uploadPath} value={{ imagePath: avatarPath }} onBusyChange={setIsUploading}
            onUploaded={({ imagePath }) => setAvatarPath(imagePath)} />
          {avatarPath && <Button type="button" size="sm" variant="ghost" disabled={isUploading}
            onClick={() => setAvatarPath(null)}>移除头像</Button>}
        </div>
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="character-name-zh">中文主显示名</Label>
              <Input id="character-name-zh" name="name_zh" defaultValue={character.name_zh} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="character-name-original">原作名称</Label>
              <Input id="character-name-original" name="name_original" defaultValue={character.name_original ?? ""} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="character-variants">翻译变体（每行一个）</Label>
            <Textarea id="character-variants" name="name_variants" rows={3} defaultValue={character.name_variants.join("\n")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="character-description">简介</Label>
            <Textarea id="character-description" name="description" rows={4}
              defaultValue={character.metadata.description ?? ""} />
          </div>
          <NamedReferences field="work" title="所属作品" idLabel="VNDB v-id" initial={character.metadata.works} />
          <NamedReferences field="voice" title="配音声优" idLabel="VNDB s-id" initial={character.metadata.voice_actors} />
          <div className="grid gap-3 sm:grid-cols-3">
            {CHARACTER_SOURCES.map(provider => (
              <div key={provider} className="space-y-2">
                <Label htmlFor={`character-${provider}`}>
                  {CHARACTER_SOURCE_LABELS[provider]} {provider === "vndb" ? "CID" : "角色 ID（每行一个）"}
                </Label>
                <Textarea id={`character-${provider}`} name={provider} rows={provider === "vndb" ? 1 : 3}
                  defaultValue={character.character_external_refs.filter(ref => ref.provider === provider)
                    .map(ref => ref.external_id).sort().join("\n")} />
              </div>
            ))}
          </div>
          <FormSubmitButton disabled={isUploading}>保存角色资料</FormSubmitButton>
        </div>
      </FormStatusFieldset>
    </TransitionActionForm>
  );
}
