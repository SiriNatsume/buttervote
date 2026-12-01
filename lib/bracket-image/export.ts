import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { serverArtifacts } from "@/lib/cache/server-artifacts";
import type { Database } from "@/lib/types";
import { bracketImageDataFromSnapshot, type BracketImageSnapshot } from "./data";
import { createBracketImageExporter, type BracketExportState } from "./export-core";
import { renderBracketImageWithAssets } from "./svg";
import { cachedSvgToPng } from "./png";
import { voteMediaBucket } from "@/lib/image/vote-media-binding";
import { readMediaRef, sha256 } from "@/lib/image/vote-media";

const stateSchema = z.object({
  groupId: z.string().uuid(), groupName: z.string(), tournamentId: z.string().uuid(),
  revision: z.string().regex(/^[a-f0-9]{64}$/), cacheable: z.boolean(),
  resultsCacheable: z.boolean().optional(),
  visibilityVersion: z.string().regex(/^\d+$/),
  assets: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/).nullable()),
  snapshot: z.unknown().optional(),
});

export async function loadBracketExportState(groupId: string, tournamentId?: string | null, snapshot = false, expected?: string) {
  const service = createServiceClient();
  if (!service) throw new Error("Bracket export service is unavailable");
  const bucket = voteMediaBucket();
  const { data, error } = await service.rpc("get_bracket_image_export_state", {
    p_group_id: groupId, p_tournament_id: tournamentId ?? null,
    p_include_snapshot: snapshot, p_expected_revision: bucket ? null : expected ?? null,
  });
  if (error) throw new Error(`Bracket export state unavailable: ${error.message}`);
  if (!data) return null;
  const parsed = stateSchema.parse(data);
  if (parsed.groupId !== groupId) throw new Error("Bracket export group mismatch");
  if (bucket) {
    const paths = Object.keys(parsed.assets).sort();
    for (let i = 0; i < paths.length; i += 8) {
      await Promise.all(paths.slice(i, i + 8).map(async (path) => {
        parsed.assets[path] = (await readMediaRef(bucket, path))?.revision ?? null;
      }));
    }
    parsed.revision = await sha256(new TextEncoder().encode(JSON.stringify([
      parsed.revision, paths.map((path) => [path, parsed.assets[path]]),
    ])));
    parsed.cacheable = (parsed.resultsCacheable ?? parsed.cacheable) && paths.every((path) => parsed.assets[path] !== null);
    if (expected && expected !== parsed.revision) return null;
  }
  return parsed;
}

async function build(state: BracketExportState) {
  const current = await loadBracketExportState(state.groupId, state.tournamentId, true, state.revision);
  if (!current?.snapshot || current.revision !== state.revision) return null;
  const data = bracketImageDataFromSnapshot(current.snapshot as BracketImageSnapshot, state.groupId, current.groupName);
  if (!data.matches.length || data.visibilityVersion !== state.visibilityVersion) return null;
  const rendered = await renderBracketImageWithAssets(data, current.assets);
  const png = await cachedSvgToPng(`bracket-${data.groupId}`, rendered.svg);
  return {
    png, visibilityVersion: data.visibilityVersion,
    complete: rendered.complete && data.matches.every((match) => !match.resultVisible
      || [match.left, match.right].every((p) => !p || p.score !== null)),
  };
}

export const exportBracketImage = createBracketImageExporter<SupabaseClient<Database>>({
  cache: serverArtifacts, loadState: loadBracketExportState, build,
  async authorize(client, groupId) {
    const { data, error } = await client.from("contest_groups").select("id").eq("id", groupId).maybeSingle();
    if (error) throw new Error("Bracket group authorization unavailable");
    return Boolean(data);
  },
});
