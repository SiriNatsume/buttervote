import { resultImageHref } from "./result-image";
import type { HallOfFameResultOption } from "./types";

export type HallOfFameConfiguration = {
  workName: string;
  hasManualPoster: boolean;
  reviewedCharacterId: string | null;
  hasCuratedContent?: boolean;
};

export function hallOfFameIssues(
  result: HallOfFameResultOption | null | undefined,
  config: HallOfFameConfiguration,
) {
  if (!result) return ["尚未关联最终排名"];
  const issues: string[] = [];
  if (result.status !== "published") issues.push("最终排名未发布");
  if (result.shared_first || result.first_place_count > 1) issues.push("存在并列第一，无法确定唯一冠军");
  else if (result.first_place_count === 0) issues.push("尚未确定冠军");
  else if (!result.character_id) issues.push("冠军缺少角色关联");
  if (!config.hasManualPoster && !result.has_image) issues.push("缺少海报，请上传海报或设置赛事图片");
  if (result.character_id && (config.workName.trim() || config.hasManualPoster || config.hasCuratedContent) &&
    config.reviewedCharacterId !== result.character_id) {
    issues.push("冠军已变更或尚未核实，请检查作品名、手动海报及夺冠资料");
  }
  return issues;
}

export const HALL_OF_FAME_BUCKET = "hall-of-fame-posters";
export const HALL_OF_FAME_MAX_FILE_SIZE = 20 * 1024 * 1024;
export const HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE = 320 * 1024;
export const HALL_OF_FAME_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const HALL_OF_FAME_THUMBNAIL_TYPES = ["image/jpeg", "image/webp"] as const;

export function getHallOfFamePosterUrl(path?: string | null) {
  if (!path) return null;
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (!baseUrl) return null;
  return `${baseUrl}/storage/v1/object/public/${HALL_OF_FAME_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function resolveHallOfFamePoster(
  posterPath: string | null,
  thumbnailPath: string | null,
  result: { result_id: string; has_image: boolean; revision: number } | null | undefined,
) {
  if (posterPath) {
    const posterUrl = getHallOfFamePosterUrl(posterPath);
    const thumbnailUrl = getHallOfFamePosterUrl(thumbnailPath) ?? posterUrl;
    if (posterUrl && thumbnailUrl) return { posterUrl, thumbnailUrl, source: "manual" as const };
  }
  if (result?.has_image) {
    const url = resultImageHref(result.result_id, result.revision);
    return { posterUrl: url, thumbnailUrl: url, source: "result" as const };
  }
  return null;
}
