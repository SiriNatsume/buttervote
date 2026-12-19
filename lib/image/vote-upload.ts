import { hasCharacterImageSignature } from "../character-search/image";
import { matchesJpegFrame } from "./jpeg-frame";
import { variantPart, voteThumbnailWidths, type MediaPart } from "./vote-media";

export async function voteUploadParts(form: FormData, path: string, file: File) {
  const original = new Uint8Array(await file.arrayBuffer());
  if (!["image/jpeg", "image/webp"].includes(file.type) || !hasCharacterImageSignature(original, file.type)) return null;
  const parts: MediaPart[] = [{ name: "original", type: file.type, bytes: original }];
  // Forms opened before deployment may contain only the cropped original.
  if (!form.has("thumbnailSet")) return { parts, widths: [] };
  if (form.get("thumbnailSet") !== "1") return null;
  const widths = [...voteThumbnailWidths(path)];
  for (const width of widths) {
    const small = form.get(`thumb-${width}`);
    if (!(small instanceof File) || small.type !== "image/jpeg" || small.size > 320 * 1024) return null;
    const bytes = new Uint8Array(await small.arrayBuffer());
    if (!matchesJpegFrame(bytes, width, width === 640 ? 360 : width)) return null;
    parts.push({ name: variantPart(width), type: small.type, bytes });
  }
  return { parts, widths };
}
