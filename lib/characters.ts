import "server-only";

import { createRequiredServiceClient } from "@/lib/supabase/service";

export async function searchCharacterCatalog(query: string, page: number) {
  const { data, error } = await createRequiredServiceClient()
    .rpc("search_character_catalog", { p_query: query, p_page: page });
  if (error) throw new Error("读取本站角色失败。", { cause: error });
  return { items: data.slice(0, 20), hasMore: page < 1000 && data.length > 20 };
}

export async function getCharacterProfile(id: string) {
  const { data, error } = await createRequiredServiceClient()
    .from("characters")
    .select("id,name_zh,name_original,name_variants,avatar_path,metadata,updated_at,character_external_refs(provider,external_id)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("读取角色档案失败。", { cause: error });
  return data;
}
