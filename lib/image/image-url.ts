import { legacyVoteImageUrl, voteMediaUrl, voteThumbnailWidths } from "./vote-media";

export function getPublicImageUrl(imagePath?: string | null): string | null {
  if (!imagePath) return null;
  return voteThumbnailWidths(imagePath).length ? voteMediaUrl(imagePath)
    : legacyVoteImageUrl(imagePath, process.env.NEXT_PUBLIC_SUPABASE_URL!);
}
