import handler from "./.open-next/worker.js";
import { VOTE_MEDIA_PREFIX } from "./lib/image/vote-media.ts";
import { redirectLegacyVoteTransform, serveVoteMedia } from "./lib/image/serve-vote-media.ts";
import resvgWasm from "./lib/bracket-image/resvg.wasm";
import { CHARACTER_THUMBNAIL_PATH, handleCharacterThumbnail } from "./lib/character-search/thumbnail-proxy.ts";

export { DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js";

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith(VOTE_MEDIA_PREFIX)) {
      if (!env.VOTE_IMAGES) return new Response("Image storage unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
      return serveVoteMedia(request, env.VOTE_IMAGES, env.NEXT_PUBLIC_SUPABASE_URL);
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const legacy = redirectLegacyVoteTransform(url, env.NEXT_PUBLIC_SUPABASE_URL);
      if (legacy) return legacy;
    }
    if (url.pathname.replace(/\/$/, "") === CHARACTER_THUMBNAIL_PATH) {
      return handleCharacterThumbnail(request, { cache: caches.default, waitUntil: (promise) => ctx.waitUntil(promise) });
    }
    // Wrangler imports a compiled module from this stable entry point. Next.js
    // may move shared helpers between route files/chunks during optimization.
    return handler.fetch(request, { ...env, RESVG_WASM: resvgWasm }, ctx);
  },
};

export default worker;
