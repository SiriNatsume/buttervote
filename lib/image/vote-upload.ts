import { hasCharacterImageSignature } from "../character-search/image";
import { variantPart, voteThumbnailWidths, type MediaPart } from "./vote-media";

// Browser canvas encoders produce baseline or progressive JPEGs. Read the
// frame dimensions before accepting a user-supplied thumbnail as this width.
function matchesJpegFrame(bytes: Uint8Array, width: number, height: number) {
  if (!hasCharacterImageSignature(bytes, "image/jpeg")) return false;
  for (let i = 2; i + 4 <= bytes.length;) {
    if (bytes[i++] !== 0xff) return false;
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i++];
    if (marker === 0xda || marker === 0xd9) return false;
    const length = bytes[i] * 256 + bytes[i + 1];
    if (length < 2 || i + length > bytes.length) return false;
    if (marker >= 0xc0 && marker <= 0xc2) {
      return length >= 8 && bytes[i + 3] * 256 + bytes[i + 4] === height
        && bytes[i + 5] * 256 + bytes[i + 6] === width;
    }
    i += length;
  }
  return false;
}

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
