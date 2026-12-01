import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { redirectLegacyVoteTransform, serveVoteMedia } from "../lib/image/serve-vote-media";
import {
  immutableUrl,
  refKey,
  voteMediaUrl,
  writeVoteMedia,
  type MediaBucket,
  type MediaPart,
} from "../lib/image/vote-media";
import { voteUploadParts } from "../lib/image/vote-upload";

const avatar = "nominations/12345678-1234-1234-1234-123456789abc/image.jpg";
const host = "https://vote.test";
const source = "https://storage.example.test";
function storage(): MediaBucket {
  const files = new Map<string, { bytes: Uint8Array<ArrayBuffer>; type: string }>();
  return {
    async put(key, value, opts) {
      files.set(key, {
        bytes: typeof value === "string" ? new TextEncoder().encode(value) : value,
        type: opts!.httpMetadata.contentType,
      });
    },
    async delete(key) {
      files.delete(key);
    },
    async head(key) {
      const blob = files.get(key);
      return blob
        ? { size: blob.bytes.length, httpEtag: '"etag"', httpMetadata: { contentType: blob.type } }
        : null;
    },
    async get(key) {
      const meta = await this.head(key);
      if (!meta) return null;
      const response = new Response(files.get(key)!.bytes);
      return {
        ...meta,
        body: response.body!,
        text: () => response.text(),
        arrayBuffer: () => response.arrayBuffer(),
      };
    },
  };
}
const files = (v: string): MediaPart[] =>
  ["original", "128.jpg"].map((name) => ({
    name,
    type: "image/jpeg",
    bytes: new TextEncoder().encode(v + name),
  }));
test("publish is atomic; replacement gets a new immutable address and old bytes still work", async () => {
  const bucket = storage();
  const read = (path: string, init?: RequestInit) =>
    serveVoteMedia(new Request(new URL(path, host), init), bucket, source);
  const old = await writeVoteMedia(bucket, avatar, files("one"), [128]);
  const url = voteMediaUrl(avatar, 128);
  const alias = await read(url);
  assert.equal(alias.headers.get("location"), immutableUrl(old.revision, "128.jpg"));
  assert.equal(alias.headers.get("cache-control"), "no-store");
  const location = alias.headers.get("location")!;
  const image = await read(location);
  assert.match(image.headers.get("cache-control")!, /immutable/);
  assert.equal(await image.text(), "one128.jpg");
  const broken = {
    ...bucket,
    put: async (
      key: string,
      value: Uint8Array<ArrayBuffer> | string,
      opts?: { httpMetadata: { contentType: string } },
    ) => {
      if (key.endsWith("/128.jpg")) throw Error("failed thumbnail");
      return bucket.put(key, value, opts);
    },
  };
  await assert.rejects(writeVoteMedia(broken, avatar, files("two"), [128]));
  assert.equal((await read(url)).headers.get("location"), location);
  const newer = await writeVoteMedia(bucket, avatar, files("two"), [128]);
  assert.notEqual(old.revision, newer.revision);
  assert.equal((await read(url)).headers.get("location"), immutableUrl(newer.revision, "128.jpg"));
  assert.equal(await (await read(location)).text(), "one128.jpg");
  assert.equal((await read(location, { headers: { "if-none-match": '"etag"' } })).status, 304);
  assert.equal((await read(location, { method: "HEAD" })).body, null);
  await bucket.delete(refKey(avatar));
  assert.equal((await read(url)).status, 404);
});
test("legacy optimizer URLs can only redirect the public vote bucket; local Next can read old originals", async () => {
  const prev = new URL("/_next/image", host);
  const remote = source + "/storage/v1/object/public/vote-images/" + avatar;
  prev.search = new URLSearchParams({ url: remote, w: "96" }).toString();
  assert.equal(
    redirectLegacyVoteTransform(prev, source)?.headers.get("location"),
    voteMediaUrl(avatar, 128),
  );
  prev.searchParams.set("url", remote.replace("public", "sign"));
  assert.equal(redirectLegacyVoteTransform(prev, source), null);
  const route = (p: string) => serveVoteMedia(new Request(host + p), undefined, source);
  assert.equal((await route(voteMediaUrl(avatar))).headers.get("location"), remote);
  assert.equal((await route(voteMediaUrl("page-assets/foo.png"))).status, 404);
  assert.equal((await route(voteMediaUrl(avatar, 999))).status, 404);
});
test("uploads validate the complete derivative set, dimensions and original bytes", async () => {
  const jpeg = async (width: number, height = width) =>
    new File(
      [
        new Uint8Array(
          await sharp({ create: { width, height, channels: 3, background: "red" } })
            .jpeg()
            .toBuffer(),
        ),
      ],
      "image.jpg",
      { type: "image/jpeg" },
    );
  const original = await jpeg(768);
  const form = new FormData();
  assert.equal((await voteUploadParts(form, avatar, original))?.widths.length, 0);
  form.set("thumbnailSet", "1");
  assert.equal(await voteUploadParts(form, avatar, original), null);
  for (const w of [128, 256, 512]) form.set("thumb-" + w, await jpeg(w));
  assert.deepEqual((await voteUploadParts(form, avatar, original))?.widths, [128, 256, 512]);
  form.set("thumb-128", await jpeg(512));
  assert.equal(await voteUploadParts(form, avatar, original), null);
  const cover = new FormData();
  cover.set("thumbnailSet", "1");
  cover.set("thumb-640", await jpeg(640, 360));
  assert.deepEqual((await voteUploadParts(cover, "homepage/hero.webp", original))?.widths, [640]);
});

test("original downloads have a versioned filename matching the bytes, including migrated references", async () => {
  const bucket = storage();
  const read = (path: string) => serveVoteMedia(new Request(new URL(path, host)), bucket, source);
  for (const [type, ext] of [["image/jpeg", "jpg"], ["image/webp", "webp"]]) {
    const original = { name: "original", type, bytes: new TextEncoder().encode(type) };
    const ref = await writeVoteMedia(bucket, "homepage/hero.webp", [original], []);
    const expected = immutableUrl(ref.revision, "original." + ext);
    assert.equal((await read(voteMediaUrl("homepage/hero.webp"))).headers.get("location"), expected);
    // The initial backfill only recorded the digest and available widths.
    await bucket.put(refKey("homepage/hero.webp"), JSON.stringify({ revision: ref.revision, widths: [] }), {
      httpMetadata: { contentType: "application/json" },
    });
    assert.equal((await read(voteMediaUrl("homepage/hero.webp", 640))).headers.get("location"), expected);
    const image = await read(expected);
    assert.equal(image.headers.get("Content-Type"), type);
    assert.equal(await image.text(), type);
    assert.equal((await read(immutableUrl(ref.revision, ext === "jpg" ? "original.webp" : "original.jpg"))).status, 404);
    assert.equal((await read(immutableUrl(ref.revision, "original"))).status, 200);
  }
});
