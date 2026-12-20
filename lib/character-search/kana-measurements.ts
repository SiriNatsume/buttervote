import { z } from "zod";
import type { createVersionedArtifactCache } from "@/lib/cache/versioned-artifact-cache";

const measurement = z.number().int().nonnegative().nullable().transform(value => value || null);
const measurementsSchema = z.object({
  height: measurement,
  bust: measurement,
  waist: measurement,
  hips: measurement,
  birthday: z.tuple([z.number().int().min(0).max(12), z.number().int().min(0).max(31)]).nullable(),
});
const responseSchema = z.object({
  results: z.array(measurementsSchema.extend({ id: z.string() })).max(1),
});
const cachedSchema = z.object({
  fetchedAt: z.number().finite().nonnegative(),
  measurements: measurementsSchema.nullable(),
});

export type KanaMeasurements = z.infer<typeof measurementsSchema>;

const FRESH_MS = 48 * 60 * 60 * 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const NAMESPACE = "kana-measurements";
const RETRY_NAMESPACE = "kana-measurements-retry";
const REVISION = "1";

async function fetchMeasurements(cid: string, fetcher: typeof fetch): Promise<KanaMeasurements | null> {
  const response = await fetcher("https://api.vndb.org/kana/character", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ filters: ["id", "=", cid], fields: "height,bust,waist,hips,birthday", results: 1 }),
    cache: "no-store",
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Kana returned HTTP ${response.status}`);
  }
  const [entry] = responseSchema.parse(await response.json()).results;
  if (!entry) return null;
  const { id, ...measurements } = entry;
  if (id !== cid) throw new Error("Kana returned an unexpected character");
  return measurements;
}

export function createKanaMeasurementLoader({
  cache,
  fetcher = fetch,
  now = Date.now,
  defer = () => {},
  warn = (error: unknown) => console.warn("Kana measurements unavailable", error instanceof Error ? error.message : "request failed"),
}: {
  cache: Pick<ReturnType<typeof createVersionedArtifactCache>, "read" | "write">;
  fetcher?: typeof fetch;
  now?: () => number;
  defer?: (task: Promise<unknown>) => void;
  warn?: (error: unknown) => void;
}) {
  const pending = new Map<string, Promise<KanaMeasurements | null>>();

  function refresh(cid: string, previous: KanaMeasurements | null) {
    const active = pending.get(cid);
    if (active) return active;
    const task = (async () => {
      if (await cache.read(RETRY_NAMESPACE, cid, REVISION)) return previous;
      try {
        const measurements = await fetchMeasurements(cid, fetcher);
        const entry = { fetchedAt: now(), measurements };
        await cache.write(NAMESPACE, cid, REVISION, new TextEncoder().encode(JSON.stringify(entry)), RETENTION_MS);
        return measurements;
      } catch (error) {
        warn(error);
        // Keep the last successful entry intact, even if another worker refreshes it.
        await cache.write(RETRY_NAMESPACE, cid, REVISION, new Uint8Array([1]), RETRY_MS);
        return previous;
      }
    })().finally(() => pending.delete(cid));
    pending.set(cid, task);
    return task;
  }

  return async (cid: string): Promise<KanaMeasurements | null> => {
    if (!/^c[1-9][0-9]*$/.test(cid)) return null;
    const bytes = await cache.read(NAMESPACE, cid, REVISION);
    if (bytes) {
      try {
        const entry = cachedSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
        if (now() - entry.fetchedAt >= FRESH_MS) defer(refresh(cid, entry.measurements));
        return entry.measurements;
      } catch (error) {
        warn(error);
      }
    }
    return refresh(cid, null);
  };
}
