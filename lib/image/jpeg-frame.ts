import { hasCharacterImageSignature } from "../character-search/image";

// Read the frame dimensions emitted by browser canvas JPEG encoders.
export function matchesJpegFrame(bytes: Uint8Array, width: number, height: number) {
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
