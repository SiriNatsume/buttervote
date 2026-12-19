import "server-only";

import { randomUUID } from "node:crypto";
import { voteMediaBucket } from "@/lib/image/vote-media-binding";
import { readMediaRef, refKey } from "@/lib/image/vote-media";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import type { Database } from "@/lib/types";

export async function submitAdmission(args: Database["public"]["Functions"]["admit_nominations"]["Args"]) {
  const db = createRequiredServiceClient();
  const result = await db.rpc("admit_nominations", args);
  return result.error && (
    result.error.code === "40P01" || result.error.code === "40001"
    || (result.error.code === "23505" && result.error.message.includes("character_external_refs_pkey"))
  )
    ? db.rpc("admit_nominations", args)
    : result;
}

export async function prepareAdmissionAvatar(characterId: string, imagePath: string | null) {
  if (!imagePath) return null;
  const path = `characters/${characterId}/${randomUUID()}/image.jpg`;
  try {
    const bucket = voteMediaBucket();
    if (bucket) {
      const media = await readMediaRef(bucket, imagePath);
      if (!media) return null;
      await bucket.put(refKey(path), JSON.stringify(media), { httpMetadata: { contentType: "application/json" } });
    } else {
      const { error } = await createRequiredServiceClient().storage.from("vote-images").copy(imagePath, path);
      if (error) throw error;
    }
    return path;
  } catch (error) {
    console.warn("Could not copy admission portrait", error);
    return null;
  }
}

export async function discardUnusedAdmissionAvatar(id: string, path: string | null) {
  if (!path) return;
  try {
    const db = createRequiredServiceClient();
    const { data, error } = await db.from("characters").select("avatar_path").eq("id", id).maybeSingle();
    if (error || data?.avatar_path === path) return;
    const bucket = voteMediaBucket();
    if (bucket) await bucket.delete(refKey(path));
    else await db.storage.from("vote-images").remove([path]);
  } catch (error) {
    console.warn("Could not clean up unreferenced admission portrait", error);
  }
}
