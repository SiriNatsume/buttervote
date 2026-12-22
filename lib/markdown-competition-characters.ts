import { getDisplayWorkNames } from "@/lib/character-display-works";
import "server-only";

import { createRequiredServiceClient } from "@/lib/supabase/service";
import { getPublicImageUrl } from "@/lib/image/image-url";
import type { CompetitionCharacters } from "@/lib/markdown-competition";

export async function loadCompetitionCharacters(ids: string[]): Promise<CompetitionCharacters> {
  if (!ids.length) return {};
  const supabase = createRequiredServiceClient();
  // Keep PostgREST query URLs short even for a full historical season.
  const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
  const records = await Promise.all(batches.map(async batch => {
    const { data, error } = await supabase.from("characters")
      .select("id,name_zh,avatar_path,metadata").in("id", batch);
    if (error) throw new Error("读取历史参赛者失败。", { cause: error });
    return data.map(row => ({
      id: row.id,
      name: row.name_zh,
      imageUrl: getPublicImageUrl(row.avatar_path),
      works: getDisplayWorkNames(row.metadata),
    }));
  }));
  return Object.fromEntries(records.flat().map(character => [character.id, character]));
}
