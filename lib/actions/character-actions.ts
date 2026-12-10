"use server";

import { revalidatePath } from "next/cache";
import { getActionAdmin } from "@/lib/auth";
import { CHARACTER_SOURCES } from "@/lib/character-search/types";
import { voteMediaBucket } from "@/lib/image/vote-media-binding";
import { characterAvatarOwner, refKey } from "@/lib/image/vote-media";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { characterProfileEdit } from "@/lib/validation/character";

function lines(value: FormDataEntryValue | null) {
  return [...new Set(String(value ?? "").split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
}

function namedReferences(form: FormData, key: string) {
  const ids = form.getAll(`${key}-id`);
  return form.getAll(`${key}-name`).map((value, i) => ({
    name: String(value).trim(),
    vndb_id: String(ids[i] ?? "").trim() || undefined,
  })).filter(row => row.name || row.vndb_id);
}

export async function updateCharacterProfile(form: FormData) {
  const auth = await getActionAdmin();
  if (!auth.ok) return { ok: false, error: auth.error };

  const parsed = characterProfileEdit.safeParse({
    id: form.get("id"),
    updatedAt: form.get("updatedAt"),
    name_zh: form.get("name_zh"),
    name_original: String(form.get("name_original") ?? "").trim() || null,
    name_variants: lines(form.get("name_variants")),
    avatar_path: form.get("avatar_path") || null,
    metadata: {
      description: String(form.get("description") ?? "").trim() || undefined,
      works: namedReferences(form, "work"),
      voice_actors: namedReferences(form, "voice"),
    },
    external_refs: CHARACTER_SOURCES.flatMap(provider =>
      lines(form.get(provider)).map(external_id => ({ provider, external_id })),
    ),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "角色资料有误。" };

  const character = parsed.data;
  const supabase = createRequiredServiceClient();
  if (character.avatar_path) {
    const { data: current, error: readError } = await supabase
      .from("characters").select("avatar_path").eq("id", character.id).maybeSingle();
    if (readError || !current) return { ok: false, error: "无法读取角色档案。" };
    if (current.avatar_path !== character.avatar_path) {
      if (characterAvatarOwner(character.avatar_path) !== character.id) {
        return { ok: false, error: "请先上传该角色的头像。" };
      }
      const bucket = voteMediaBucket();
      const exists = bucket
        ? await bucket.head(refKey(character.avatar_path))
        : (await supabase.storage.from("vote-images").exists(character.avatar_path)).data;
      if (!exists) return { ok: false, error: "找不到上传的头像，请重新上传。" };
    }
  }

  const { error } = await supabase.rpc("update_character_profile", {
    p_id: character.id,
    p_expected_updated_at: character.updatedAt,
    p_name_zh: character.name_zh,
    p_name_original: character.name_original,
    p_name_variants: character.name_variants,
    p_avatar_path: character.avatar_path,
    p_metadata: character.metadata,
    p_external_refs: character.external_refs,
  });
  if (error?.code === "23505") {
    return { ok: false, error: "有外部角色条目已关联其他档案，请核对来源和 ID。" };
  }
  if (error?.code === "P0002") {
    return { ok: false, error: "角色资料已更新或不可编辑，请刷新页面后重试。" };
  }
  if (error) {
    console.error("Character profile update failed", error);
    return { ok: false, error: "保存角色资料失败，请稍后重试。" };
  }

  revalidatePath("/admin/characters");
  revalidatePath(`/admin/characters/${character.id}`);
  revalidatePath(`/characters/${character.id}`);
  return { ok: true, message: "角色资料已保存。" };
}
