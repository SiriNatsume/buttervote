export const RESULT_IMAGE_BUCKET = "result-images";
export const RESULT_IMAGE_WIDTH = 900;
export const RESULT_IMAGE_HEIGHT = 1200;
export const RESULT_IMAGE_MAX_BYTES = 1024 * 1024;

export function resultImageHref(id: string, revision: number) {
  return "/api/results/" + id + "/image?v=" + revision;
}
