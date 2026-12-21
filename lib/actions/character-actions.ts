"use server";

import { revalidatePath } from "next/cache";
import { getActionAdmin } from "@/lib/auth";
import { voteMediaBucket } from "@/lib/image/vote-media-binding";
import { characterAvatarOwner, refKey } from "@/lib/image/vote-media";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { characterProfileCreate, characterProfileEdit } from "@/lib/validation/character";
import { parseNominationCharacter } from "@/lib/validation/nomination-character";

function profileFields(form: FormData) {
  const parsed = parseNominationCharacter(form.get("characterSelection"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "角色资料有误。" };
  const selection = parsed.data;
  if (selection?.kind !== "new") return { error: "请填写角色资料。" };
  return {
    fields: {
      id: form.get("id"),
      name_zh: selection.name_zh ?? "",
      name_original: selection.name_original || null,
      name_variants: selection.name_variants ?? [],
      avatar_path: form.get("avatar_path") || null,
      metadata: {
        description: String(form.get("description") ?? "").trim() || undefined,
        works: selection.works,
        custom_display_works: selection.custom_display_works,
        voice_actors: selection.voice_actors ?? [],
      },
      external_refs: selection.refs,
    },
  };
}

async function verifyAvatar(supabase: ReturnType<typeof createRequiredServiceClient>, characterId: string, path: string) {
  if (characterAvatarOwner(path) !== characterId) return "请先上传该角色的头像。";
  const bucket = voteMediaBucket();
  const exists = bucket ? await bucket.head(refKey(path)) : (await supabase.storage.from("vote-images").exists(path)).data;
  return exists ? null : "找不到上传的头像，请重新上传。";
}

export async function createCharacterProfile(form: FormData) {
  const auth = await getActionAdmin();
  if (!auth.ok) return { ok: false, error: auth.error };

  const { fields, error: fieldError } = profileFields(form);
  if (fieldError) return { ok: false, error: fieldError };
  const parsed = characterProfileCreate.safeParse(fields);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "角色资料有误。" };

  const character = parsed.data;
  const supabase = createRequiredServiceClient();
  if (character.avatar_path) {
    const error = await verifyAvatar(supabase, character.id, character.avatar_path);
    if (error) return { ok: false, error };
  }
  const { data, error } = await supabase.rpc("create_character_profile", {
    p_id: character.id,
    p_name_zh: character.name_zh,
    p_name_original: character.name_original,
    p_name_variants: character.name_variants,
    p_metadata: character.metadata,
    p_external_refs: character.external_refs,
    p_avatar_path: character.avatar_path,
  });
  if (error?.code === "23505") {
    return { ok: false, error: "有外部角色条目已关联其他档案，请核对来源和 ID。" };
  }
  if (error || !data) {
    console.error("Character profile creation failed", error);
    return { ok: false, error: "新增角色失败，请稍后重试。" };
  }

  revalidatePath("/admin/characters");
  revalidatePath("/characters");
  revalidatePath(`/characters/${data}`);
  return { ok: true, message: "角色档案已创建。", redirectTo: `/admin/characters/${data}` };
}

export async function updateCharacterProfile(form: FormData) {
  const auth = await getActionAdmin();
  if (!auth.ok) return { ok: false, error: auth.error };

  const { fields, error: fieldError } = profileFields(form);
  if (fieldError) return { ok: false, error: fieldError };
  const parsed = characterProfileEdit.safeParse({
    ...fields,
    updatedAt: form.get("updatedAt"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "角色资料有误。" };

  const character = parsed.data;
  const supabase = createRequiredServiceClient();
  if (character.avatar_path) {
    const { data: current, error: readError } = await supabase
      .from("characters").select("avatar_path").eq("id", character.id).maybeSingle();
    if (readError || !current) return { ok: false, error: "无法读取角色档案。" };
    if (current.avatar_path !== character.avatar_path) {
      const error = await verifyAvatar(supabase, character.id, character.avatar_path);
      if (error) return { ok: false, error };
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
  revalidatePath("/characters");
  revalidatePath(`/admin/characters/${character.id}`);
  revalidatePath(`/characters/${character.id}`);
  revalidatePath("/hall-of-fame");
  revalidatePath("/admin/hall-of-fame");
  revalidatePath("/history");
  return { ok: true, message: "角色资料已保存。" };
}
