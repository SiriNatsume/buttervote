import "server-only";

import { createPublicClient } from "@/lib/supabase/public";
import { createRequiredServiceClient } from "@/lib/supabase/service";

export async function searchCharacterCatalog(query: string, page: number, withSources = false) {
  const { data, error } = await createRequiredServiceClient()
    .rpc(withSources ? "search_sourced_characters" : "search_character_catalog", { p_query: query, p_page: page });
  if (error) throw new Error("读取本站角色失败。", { cause: error });
  return { items: data.slice(0, 20), hasMore: page < 1000 && data.length > 20 };
}

export async function searchCharacterDirectory(name: string, work: string, page: number) {
  const { data, error } = await createPublicClient()
    .rpc("list_character_directory_page", { p_name: name, p_work: work, p_page: page });
  if (error) throw new Error("查询角色失败。", { cause: error });
  return data;
}

export async function searchCharacters(searchText: string, page: number) {
  const { data, error } = await createPublicClient()
    .rpc("search_characters", { p_search_text: searchText, p_page: page });
  if (error) throw new Error("查询角色失败。", { cause: error });
  return data;
}

const characterProfileFields = "id,name_zh,name_original,name_variants,avatar_path,metadata,updated_at,character_external_refs(provider,external_id)";

export async function listAdminCharacterProfiles(query: string, page: number) {
  const directory = await searchCharacterDirectory(query, "", page);
  const ids = directory.items.map(item => item.id);
  if (!ids.length) return { ...directory, items: [] };

  const { data, error } = await createRequiredServiceClient().from("characters")
    .select(characterProfileFields).in("id", ids).order("id");
  if (error) throw new Error("读取角色档案列表失败。", { cause: error });
  return { ...directory, items: data };
}

export async function getCharacterProfile(id: string) {
  const { data, error } = await createRequiredServiceClient()
    .from("characters")
    .select(characterProfileFields)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("读取角色档案失败。", { cause: error });
  return data;
}

export async function getPublicCharacterTournamentAvatar(id: string) {
  const { data, error } = await createPublicClient()
    .rpc("get_public_character_tournament_avatar", { p_character_id: id });
  if (error) {
    console.error("读取角色参赛头像失败。", error);
    return null;
  }
  return data;
}
