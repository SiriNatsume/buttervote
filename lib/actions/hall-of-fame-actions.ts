"use server";

import { revalidatePath } from "next/cache";
import { getActionAdmin } from "@/lib/auth";
import { HALL_OF_FAME_BUCKET } from "@/lib/hall-of-fame";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import {
  getValidationMessage,
  hallOfFameEntryIdSchema,
  hallOfFameOrderSchema,
} from "@/lib/validation/hall-of-fame";

type HallOfFameActionResult =
  | { ok: true; message: string; warning?: string }
  | { ok: false; error: string };

function refreshHallOfFame() {
  revalidatePath("/hall-of-fame");
  revalidatePath("/admin");
  revalidatePath("/admin/hall-of-fame");
}

export async function reorderHallOfFameEntriesAction(
  entryIds: string[],
): Promise<HallOfFameActionResult> {
  const admin = await getActionAdmin();
  if (!admin.ok) return { ok: false, error: admin.error };

  const parsed = hallOfFameOrderSchema.safeParse(entryIds);
  if (!parsed.success) {
    return { ok: false, error: getValidationMessage(parsed.error) };
  }

  const supabase = createRequiredServiceClient();
  const { error } = await supabase.rpc("reorder_hall_of_fame_entries", {
    p_entry_ids: parsed.data,
  });

  if (error) return { ok: false, error: error.message };

  refreshHallOfFame();
  return { ok: true, message: "排序已保存。" };
}

export async function deleteHallOfFameEntryAction(
  entryId: string,
): Promise<HallOfFameActionResult> {
  const admin = await getActionAdmin();
  if (!admin.ok) return { ok: false, error: admin.error };

  const parsed = hallOfFameEntryIdSchema.safeParse(entryId);
  if (!parsed.success) {
    return { ok: false, error: getValidationMessage(parsed.error) };
  }

  const supabase = createRequiredServiceClient();
  const { data: entry, error: lookupError } = await supabase
    .from("hall_of_fame_entries")
    .select("id,poster_path,thumbnail_path")
    .eq("id", parsed.data)
    .maybeSingle();

  if (lookupError) return { ok: false, error: lookupError.message };
  if (!entry) return { ok: false, error: "冠军殿堂条目不存在。" };

  const { error: deleteError } = await supabase
    .from("hall_of_fame_entries")
    .delete()
    .eq("id", entry.id);

  if (deleteError) return { ok: false, error: deleteError.message };

  const paths = [entry.poster_path, entry.thumbnail_path].filter((path): path is string => Boolean(path));
  const { error: storageError } = paths.length
    ? await supabase.storage.from(HALL_OF_FAME_BUCKET).remove(paths)
    : { error: null };

  refreshHallOfFame();
  if (storageError) {
    console.error(
      `[hall-of-fame] deleted entry asset cleanup failed: ${storageError.message}`,
    );
    return {
      ok: true,
      message: "冠军殿堂条目已删除。",
      warning: "条目已删除，但图片文件清理失败，请稍后检查 Storage。",
    };
  }

  return { ok: true, message: "冠军殿堂条目已删除。" };
}
