"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormStatusFieldset } from "@/components/form-status-fieldset";
import { FormSubmitButton } from "@/components/form-submit-button";
import { ImageCropUpload } from "@/components/image-crop-upload";
import { NominationCharacterFields } from "@/components/nomination-character-fields";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCharacterProfile, updateCharacterProfile } from "@/lib/actions/character-actions";
import type { Character, CharacterExternalRef } from "@/lib/types";
import type { NominationCharacterSelection } from "@/lib/validation/nomination-character";

type CharacterFormValue = Pick<Character,
  "id" | "name_zh" | "name_original" | "name_variants" | "avatar_path" | "metadata"
> & { updated_at?: string; character_external_refs: Pick<CharacterExternalRef, "provider" | "external_id">[] };

export function CharacterProfileForm({ character, uploadPath }: { character: CharacterFormValue; uploadPath: string }) {
  const router = useRouter();
  const [avatarPath, setAvatarPath] = useState(character.avatar_path);
  const [isUploading, setIsUploading] = useState(false);
  const [selection, setSelection] = useState<NominationCharacterSelection | null>({
    kind: "new",
    name_zh: character.name_zh,
    name_original: character.name_original ?? undefined,
    name_variants: character.name_variants,
    works: character.metadata.works,
    custom_display_works: character.metadata.custom_display_works,
    voice_actors: character.metadata.voice_actors,
    refs: character.character_external_refs,
  });
  const editing = Boolean(character.updated_at);

  return (
    <TransitionActionForm action={editing ? updateCharacterProfile : createCharacterProfile}>
      <FormStatusFieldset className="grid gap-6 lg:grid-cols-[12rem_1fr]">
        <input type="hidden" name="id" value={character.id} />
        {editing && <input type="hidden" name="updatedAt" value={character.updated_at} />}
        <input type="hidden" name="avatar_path" value={avatarPath ?? ""} />
        <input type="hidden" name="characterSelection" value={JSON.stringify(selection)} />
        <div className="max-w-48 space-y-2">
          <h2 className="font-semibold">头像</h2>
          <ImageCropUpload key={avatarPath ? "with-avatar" : "without-avatar"} mode="character-avatar"
            storagePath={uploadPath} value={{ imagePath: avatarPath }} onBusyChange={setIsUploading}
            characterSearchQuery={selection?.kind === "new" ? selection.name_zh : undefined}
            onUploaded={({ imagePath }) => setAvatarPath(imagePath)} />
          {avatarPath && <Button type="button" size="sm" variant="ghost" disabled={isUploading}
            onClick={() => setAvatarPath(null)}>移除头像</Button>}
        </div>
        <div className="space-y-5">
          <NominationCharacterFields value={selection} onChange={setSelection} requireSource={false}
            onSelectExisting={existing => router.push(`/admin/characters/${existing.id}`)} />
          <div className="space-y-2">
            <Label htmlFor="character-description">简介</Label>
            <Textarea id="character-description" name="description" rows={4}
              defaultValue={character.metadata.description ?? ""} />
          </div>
          <FormSubmitButton formMethod="post" disabled={isUploading}>
            {editing ? "保存角色资料" : "创建角色档案"}
          </FormSubmitButton>
        </div>
      </FormStatusFieldset>
    </TransitionActionForm>
  );
}
