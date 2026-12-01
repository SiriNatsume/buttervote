import assert from "node:assert/strict";
import test from "node:test";
import { getVoteImageSources } from "../lib/image/responsive-image";
import { voteMediaUrl } from "../lib/image/vote-media";

const origin = "https://storage.example.test";
const avatar = "candidates/12345678-1234-1234-1234-123456789abc/image.jpg";
test("the browser selects only precomputed portrait and cover sizes", () => {
  const base = voteMediaUrl(avatar);
  assert.equal(getVoteImageSources(base, 128).srcSet, base + "?w=128 128w");
  assert.deepEqual(getVoteImageSources(base).srcSet?.split(", "), [
    base + "?w=128 128w",
    base + "?w=256 256w",
    base + "?w=512 512w",
    base + " 768w",
  ]);
  const cover = voteMediaUrl("homepage/hero.webp");
  assert.equal(
    getVoteImageSources(cover + "?v=42").srcSet,
    cover + "?w=640&v=42 640w, " + cover + "?v=42 1280w",
  );
});

test("cached Storage URLs are mapped to the site, private and foreign images are left alone", (t) => {
  const original = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = origin;
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = original;
  });
  const path = "/storage/v1/object/public/vote-images/" + avatar;
  assert.equal(getVoteImageSources(origin + path, 128).src, voteMediaUrl(avatar, 128));
  for (const src of [
    "https://elsewhere.test" + path,
    origin + path.replace("/public/", "/sign/"),
    origin + path.replace("vote-images/", "page-assets/"),
    "/img/local.webp",
    "blob:https://local/1",
  ]) {
    assert.deepEqual(getVoteImageSources(src), { src });
  }
});
