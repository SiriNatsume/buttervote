import assert from "node:assert/strict";
import test from "node:test";
import { createVersionedArtifactCache, type Artifact } from "../lib/cache/versioned-artifact-cache";
import { createKanaMeasurementLoader } from "../lib/character-search/kana-measurements";

const hour = 60 * 60 * 1000;
const measurements = { height: 154, bust: 80, waist: 59, hips: 84, birthday: [12, 5] };

test("Kana measurements use the stored CID, fetch only requested fields, and remain fresh for 48 hours", async () => {
  let now = 0;
  let calls = 0;
  const cache = createVersionedArtifactCache({ now: () => now });
  const load = createKanaMeasurementLoader({ cache, now: () => now, fetcher: async (url, options) => {
    calls++;
    assert.equal(url, "https://api.vndb.org/kana/character");
    assert.deepEqual(JSON.parse(String(options?.body)), {
      filters: ["id", "=", "c42"], fields: "height,bust,waist,hips,birthday", results: 1,
    });
    return Response.json({ results: [{ id: "c42", ...measurements, description: "Unrequested field" }] });
  } });
  assert.equal(await load("invalid"), null);
  assert.deepEqual(await Promise.all([load("c42"), load("c42")]), [measurements, measurements]);
  now = 48 * hour - 1;
  assert.deepEqual(await load("c42"), measurements);
  assert.equal(calls, 1);
});

test("expired successful results survive API failures across workers and refresh after the retry interval", async () => {
  let now = 0;
  let calls = 0;
  let failure = false;
  const objects = new Map<string, Artifact>();
  const store = {
    get: async (key: string) => objects.get(key) ?? null,
    put: async (key: string, artifact: Artifact) => { objects.set(key, artifact); },
  };
  const deferred: Promise<unknown>[] = [];
  const newWorker = () => createKanaMeasurementLoader({
    cache: createVersionedArtifactCache({ store, now: () => now }),
    now: () => now, defer: task => deferred.push(task), warn: () => {},
    fetcher: async () => {
      calls++;
      return failure ? new Response(null, { status: 503 }) : Response.json({ results: [{ ...measurements, id: "c42", height: calls === 1 ? 154 : 155 }] });
    },
  });
  assert.deepEqual(await newWorker()("c42"), measurements);
  now = 48 * hour;
  failure = true;
  assert.deepEqual(await newWorker()("c42"), measurements);
  await Promise.all(deferred.splice(0));
  assert.equal(calls, 2);
  assert.deepEqual(await newWorker()("c42"), measurements);
  await Promise.all(deferred.splice(0));
  assert.equal(calls, 2);
  now += 10 * 60 * 1000;
  failure = false;
  const worker = newWorker();
  assert.deepEqual(await worker("c42"), measurements);
  await Promise.all(deferred.splice(0));
  assert.equal(calls, 3);
  assert.deepEqual(await newWorker()("c42"), { ...measurements, height: 155 });
});

test("missing or malformed external data stays optional and never crosses CID boundaries", async () => {
  let calls = 0;
  const cache = createVersionedArtifactCache();
  const load = createKanaMeasurementLoader({ cache, warn: () => {}, fetcher: async (_url, options) => {
    calls++;
    const cid = JSON.parse(String(options?.body)).filters[2];
    if (cid === "c42") return Response.json({ results: [] });
    if (cid === "c43") return Response.json({ results: [{ ...measurements, id: "c42" }] });
    return Response.json({ results: [{ id: cid, height: null, bust: 0, waist: null, hips: 84, birthday: [12, 0] }] });
  } });
  assert.equal(await load("c42"), null);
  assert.equal(await load("c42"), null);
  assert.equal(await load("c43"), null);
  assert.equal(await load("c43"), null);
  assert.deepEqual(await load("c44"), { height: null, bust: null, waist: null, hips: 84, birthday: [12, 0] });
  assert.equal(calls, 3);
});
