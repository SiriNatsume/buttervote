import { serveVoteMedia } from "@/lib/image/serve-vote-media";
import { voteMediaBucket } from "@/lib/image/vote-media-binding";

// Cloudflare serves this path before OpenNext. A plain Next server uses its
// configured Supabase Storage as the source, including local development.
export async function GET(request: Request) {
  return serveVoteMedia(request, voteMediaBucket(), process.env.NEXT_PUBLIC_SUPABASE_URL!);
}

export const HEAD = GET;
