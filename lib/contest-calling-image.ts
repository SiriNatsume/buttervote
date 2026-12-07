import "server-only";

import { legacyVoteImageUrl, voteThumbnailWidths } from "@/lib/image/vote-media";
import { readVotePortrait, voteMediaBucket } from "@/lib/image/vote-media-binding";
import { getContestCallingDisplayState } from "@/lib/contest-calling";
import { buildContestCallingSvg, type ContestCallingImageOptions } from "@/lib/contest-calling-layout";

type CloudflareImageRequestInit = RequestInit & {
  cf?: { image?: { width?: number; height?: number; fit?: string; format?: string; quality?: number } };
};

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const EMBEDDED_IMAGE_SIZE = 512;

function imageUrlForPath(imagePath: string | null) {
  if (!imagePath) {
    return null;
  }
  if (imagePath.startsWith("data:")) {
    return imagePath;
  }
  return legacyVoteImageUrl(imagePath, process.env.NEXT_PUBLIC_SUPABASE_URL!);
}

function supportedImageContentType(bytes: Uint8Array, responseType: string) {
  const normalized = responseType.toLowerCase();
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

  if (isPng) {
    return "image/png";
  }
  if (isJpeg) {
    return "image/jpeg";
  }
  if (normalized === "image/png" || normalized === "image/jpeg") {
    return normalized;
  }
  return null;
}

async function fetchImageDataUrl(imagePath: string | null) {
  const r2 = voteMediaBucket();
  if (r2 && imagePath && voteThumbnailWidths(imagePath).length) {
    const bytes = await readVotePortrait(r2, imagePath);
    if (!bytes) return null;
    const type = supportedImageContentType(bytes, "");
    return type ? `data:${type};base64,${Buffer.from(bytes).toString("base64")}` : null;
  }
  const url = imageUrlForPath(imagePath);
  if (!url) {
    return null;
  }
  if (url.startsWith("data:")) {
    return url;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const init: CloudflareImageRequestInit = {
      cache: "force-cache",
      headers: { accept: "image/png,image/jpeg,*/*;q=0.1" },
      signal: controller.signal,
      cf: {
        image: {
          width: EMBEDDED_IMAGE_SIZE,
          height: EMBEDDED_IMAGE_SIZE,
          fit: "cover",
          format: "jpeg",
          quality: 90,
        },
      },
    };
    const response = await fetch(url, init);
    if (!response.ok) {
      return null;
    }
    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_IMAGE_BYTES) {
      return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_IMAGE_BYTES) return null;
    const contentType = supportedImageContentType(
      bytes,
      response.headers.get("content-type")?.split(";")[0] || "",
    );
    if (!contentType) {
      return null;
    }
    return `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch (error) {
    console.error("Failed to embed contest calling image asset.", error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function renderContestCallingSvg(params: ContestCallingImageOptions) {
  const display = getContestCallingDisplayState(params);
  const subjects = display.scores.length === 2
    ? display.scores.map((score) => ({ id: score.candidateId, path: score.imagePath }))
    : display.currentEvent
      ? [{ id: display.currentEvent.candidateId, path: display.currentEvent.candidateSnapshot.imagePath }]
      : [];
  const images = new Map(await Promise.all(subjects.map(async (subject) =>
    [subject.id, await fetchImageDataUrl(subject.path)] as const,
  )));
  return buildContestCallingSvg(params, images);
}
