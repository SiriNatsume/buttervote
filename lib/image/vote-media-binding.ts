import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { blobKey, readMediaRef, variantPart, type MediaBucket } from "./vote-media";

declare global { interface CloudflareEnv { VOTE_IMAGES?: MediaBucket } }

export function voteMediaBucket(): MediaBucket | undefined {
  let context;
  try { context = getCloudflareContext(); } catch { return undefined; }
  if (!context.env.VOTE_IMAGES) throw new Error("Missing VOTE_IMAGES R2 binding");
  return context.env.VOTE_IMAGES;
}

export async function readVotePortrait(bucket: MediaBucket, path: string, knownRevision?: string | null) {
  const revision = knownRevision ?? (await readMediaRef(bucket, path))?.revision;
  if (!revision) return null;
  // Historical clients could upload just a JPEG original.
  const image = await bucket.get(blobKey(revision, variantPart(256))) ?? await bucket.get(blobKey(revision, "original"));
  if (!image) return null;
  if (image.size > 2 * 1024 * 1024) { await image.body.cancel(); return null; }
  return new Uint8Array(await image.arrayBuffer());
}
