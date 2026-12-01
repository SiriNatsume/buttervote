import { getImageThumbnailBlob } from "./crop-image";
import { voteThumbnailWidths } from "./vote-media";

export async function voteUploadForm(bucket: string, path: string, original: Blob, filename: string) {
  const form = new FormData();
  form.set("bucket", bucket);
  form.set("storagePath", path);
  form.set("file", original, filename);
  form.set("thumbnailSet", "1");
  for (const width of voteThumbnailWidths(path)) {
    const small = await getImageThumbnailBlob(original, {
      maxWidth: width, maxHeight: width, mimeType: "image/jpeg", quality: 0.8, maxSizeBytes: 320 * 1024,
    });
    form.set(`thumb-${width}`, small.blob, `${width}.jpg`);
  }
  return form;
}
