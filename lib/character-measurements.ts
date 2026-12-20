import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { serverArtifacts } from "@/lib/cache/server-artifacts";
import { createKanaMeasurementLoader } from "@/lib/character-search/kana-measurements";

const load = createKanaMeasurementLoader({
  cache: serverArtifacts,
  defer(task) {
    // Keep stale-entry refreshes alive after sending the page on Cloudflare.
    try { getCloudflareContext().ctx.waitUntil(task); }
    catch { /* The local Node server has no Cloudflare request context. */ }
  },
});

export async function loadCharacterMeasurements(cid: string) {
  try { return await load(cid); }
  catch (error) {
    console.warn("Character measurements unavailable", error instanceof Error ? error.message : "cache error");
    return null;
  }
}
