import {
  VOTE_MEDIA_PREFIX, blobKey, immutableUrl, legacyVoteImageUrl, originalPart, readMediaRef,
  variantPart, voteMediaUrl, voteThumbnailWidths, type MediaBucket,
} from "./vote-media";

function redirect(location: string) {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
function missing() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function serveVoteMedia(request: Request, bucket: MediaBucket | undefined, storageOrigin: string) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  const url = new URL(request.url);
  const path = url.pathname.slice(VOTE_MEDIA_PREFIX.length);
  if (!url.pathname.startsWith(VOTE_MEDIA_PREFIX)) return missing();
  const immutable = /^_v\/([a-f0-9]{64})\/(original(?:\.jpg|\.webp)?|(?:128|256|512|640)\.jpg)$/.exec(path);
  if (immutable && bucket) {
    const part = immutable[2];
    const key = blobKey(immutable[1], part.startsWith("original") ? "original" : part);
    const body = request.method === "GET" ? await bucket.get(key) : null;
    const object = request.method === "HEAD" ? await bucket.head(key) : body;
    if (!object) return missing();
    const type = object.httpMetadata?.contentType;
    if ((type !== "image/jpeg" && type !== "image/webp") ||
      (part.startsWith("original.") && part !== originalPart(type))) {
      await body?.body.cancel();
      return missing();
    }
    const headers = new Headers({
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Type": type, "X-Content-Type-Options": "nosniff",
      ETag: object.httpEtag,
    });
    if (request.headers.get("if-none-match") === object.httpEtag) {
      await body?.body.cancel();
      return new Response(null, { status: 304, headers });
    }
    headers.set("Content-Length", String(object.size));
    return new Response(body?.body ?? null, { headers });
  }

  const widths = voteThumbnailWidths(path);
  const widthParam = url.searchParams.get("w");
  const width = Number(widthParam);
  if (!widths.length || (widthParam !== null && (!widths.includes(width) || String(width) !== widthParam))) return missing();
  if (!bucket) return redirect(legacyVoteImageUrl(path, storageOrigin));
  const ref = await readMediaRef(bucket, path);
  if (!ref) return missing();
  if (ref.widths.includes(width)) return redirect(immutableUrl(ref.revision, variantPart(width)));
  // Some historical .webp paths contain JPEG bytes. Use the stored MIME when
  // assigning a public filename, including for refs written before it was recorded.
  const type = ref.originalType ?? (await bucket.head(blobKey(ref.revision, "original")))?.httpMetadata?.contentType;
  const part = originalPart(type);
  return part ? redirect(immutableUrl(ref.revision, part)) : missing();
}

// Older cached pages can still contain the pre-migration Next image URLs.
export function redirectLegacyVoteTransform(url: URL, storageOrigin: string) {
  if (url.pathname !== "/_next/image") return null;
  let source: URL;
  try { source = new URL(url.searchParams.get("url") ?? ""); } catch { return null; }
  const prefix = "/storage/v1/object/public/vote-images/";
  if (source.origin !== new URL(storageOrigin).origin || !source.pathname.startsWith(prefix)) return null;
  const path = source.pathname.slice(prefix.length);
  const widths = voteThumbnailWidths(path);
  if (!widths.length) return null;
  const requested = Number(url.searchParams.get("w"));
  return redirect(voteMediaUrl(path, widths.find((width) => width >= requested)));
}
