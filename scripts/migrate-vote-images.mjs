// Run with Node 24. The manifest comes from a read-only inventory of storage.objects.
// --prepare downloads and validates locally. --apply publishes verified bundles.
// --verify reads R2 back without writing. Original Supabase objects are never modified.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import {
  blobKey,
  refKey,
  mediaRevision,
  legacyVoteImageUrl,
  voteThumbnailWidths,
  variantPart,
} from "../lib/image/vote-media.ts";

const { values: args } = parseArgs({
  options: {
    manifest: { type: "string" },
    account: { type: "string" },
    bucket: { type: "string" },
    cache: { type: "string", default: ".local/vote-media-migration" },
    prepare: { type: "boolean" },
    apply: { type: "boolean" },
    verify: { type: "boolean" },
  },
});
if (!args.manifest || [args.prepare, args.apply, args.verify].filter(Boolean).length !== 1) {
  throw new Error("Pass --manifest FILE and one of --prepare, --apply, --verify");
}
const manifest = JSON.parse(await readFile(args.manifest, "utf8"));
if (
  !/^[a-z]{20}$/.test(manifest.project) ||
  manifest.bucket !== "vote-images" ||
  !manifest.objects?.length
) {
  throw new Error("Expected a nonempty vote-images inventory with a Supabase project ref");
}
const account = args.account ?? process.env.CLOUDFLARE_ACCOUNT_ID;
if (
  !args.prepare &&
  (!/^[a-f0-9]{32}$/.test(account ?? "") ||
    !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(args.bucket ?? ""))
) {
  throw new Error("Specify the target --account ID and --bucket NAME");
}
const names = new Set();
for (const { name, version, size } of manifest.objects) {
  if (
    !voteThumbnailWidths(name).length ||
    names.has(name) ||
    !version ||
    !(size > 0 && size <= 2 * 1024 * 1024)
  ) {
    throw new Error("Unsupported or duplicate source object: " + name);
  }
  names.add(name);
}
const origin = `https://${manifest.project}.supabase.co`;
const target = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${args.bucket}/objects/`;
const cacheDir = path.resolve(args.cache, manifest.project);
await mkdir(cacheDir, { recursive: true, mode: 0o700 });
let token;
function currentToken() {
  if (!token)
    token =
      process.env.CLOUDFLARE_API_TOKEN ||
      JSON.parse(
        execFileSync(
          process.execPath,
          ["node_modules/wrangler/bin/wrangler.js", "auth", "token", "--json"],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        ),
      ).token;
  if (!token) throw new Error("Wrangler requires a Cloudflare login");
  return token;
}
const hash = (bytes, algorithm = "sha256") => createHash(algorithm).update(bytes).digest("hex");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let nextR2Request = 0;
let limitedUntil = 0;
async function request(url, options = {}, r2 = false) {
  for (let attempt = 0; ; attempt++) {
    const headers = new Headers(options.headers);
    if (r2) {
      // The management API budget is shared by all uses of the account.
      const slot = Math.max(Date.now(), nextR2Request, limitedUntil);
      nextR2Request = slot + 300;
      await sleep(Math.max(0, slot - Date.now()));
      if (Date.now() < limitedUntil) {
        attempt--;
        continue;
      }
      headers.set("Authorization", "Bearer " + currentToken());
    }
    let res;
    try {
      const upstream = await fetch(url, {
        ...options,
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(45000),
      });
      // The connection can also drop after headers. Finish the small object
      // inside the retry boundary before using it for checksums or pointers.
      const bytes = await upstream.arrayBuffer();
      res = new Response(bytes.byteLength ? bytes : null, {
        status: upstream.status,
        headers: upstream.headers,
      });
    } catch (error) {
      if (attempt >= 4) throw error;
      await sleep((attempt + 1) * 1000);
      continue;
    }
    if (r2 && res.status === 401 && attempt === 0 && !process.env.CLOUDFLARE_API_TOKEN) {
      await res.body?.cancel();
      token = undefined;
      continue;
    }
    if (res.status === 429 && r2 && attempt < 8) {
      const wait = Math.max(1000, (Number(res.headers.get("retry-after")) || 300) * 1000);
      if (Date.now() >= limitedUntil)
        console.log(
          `Cloudflare requested a pause. Resuming after ${Math.ceil(wait / 1000)} seconds.`,
        );
      limitedUntil = Math.max(limitedUntil, Date.now() + wait + 1000);
      await res.body?.cancel();
      continue;
    }
    if (attempt < 5 && (res.status === 429 || res.status >= 500)) {
      await res.body?.cancel();
      await sleep(
        Math.min(
          310000,
          Math.max(2 ** attempt * 1000, Number(res.headers.get("Retry-After") ?? 0) * 1000),
        ),
      );
      continue;
    }
    return res;
  }
}
async function r2Request(key, options) {
  const res = await request(
    target + key.split("/").map(encodeURIComponent).join("/"),
    options,
    true,
  );
  if (res.status !== 404 && !res.ok) {
    await res.body?.cancel();
    throw new Error(`R2 ${options?.method ?? "GET"} ${key}: HTTP ${res.status}`);
  }
  return res;
}
function checkOriginal(bytes, item) {
  if (bytes.length !== Number(item.size)) throw new Error("Source length mismatch: " + item.name);
  const md5 = (item.etag ?? "").replaceAll('"', "");
  if (/^[a-f0-9]{32}$/i.test(md5) && hash(bytes, "md5") !== md5.toLowerCase()) {
    throw new Error("Source checksum changed: " + item.name + "; refresh the inventory");
  }
}
async function original(item) {
  const file = path.join(cacheDir, hash(item.name + ":" + item.version));
  try {
    const data = await readFile(file);
    checkOriginal(data, item);
    return data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const url = new URL(legacyVoteImageUrl(item.name, origin));
  url.searchParams.set("revision", item.version);
  const res = await request(url);
  if (!res.ok) throw new Error(`Supabase ${item.name}: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  checkOriginal(data, item);
  await writeFile(file + ".tmp", data, { mode: 0o600 });
  await rename(file + ".tmp", file);
  return data;
}
const ensured = new Map();
let written = 0;
async function checkPart(key, part) {
  const res = await r2Request(key);
  if (res.status === 404) {
    await res.body?.cancel();
    return false;
  }
  const same = hash(new Uint8Array(await res.arrayBuffer())) === hash(part.bytes);
  if (!same || res.headers.get("content-type")?.split(";")[0] !== part.type)
    throw new Error("R2 bytes or MIME mismatch: " + key);
  return true;
}
function ensurePart(key, part) {
  if (!ensured.has(key))
    ensured.set(
      key,
      (async () => {
        if (!args.apply) {
          if (!(await checkPart(key, part))) throw new Error("Missing R2 object: " + key);
          return;
        }
        const res = await r2Request(key, {
          method: "PUT",
          body: part.bytes,
          headers: { "content-type": part.type },
        });
        if (!res.ok) throw new Error("R2 upload failed: " + key);
        await res.arrayBuffer();
        written++;
        if (!(await checkPart(key, part))) throw new Error("Could not verify R2 upload: " + key);
      })(),
    );
  return ensured.get(key);
}
let thumbs = 0,
  thumbBytes = 0;
async function migrate(item) {
  const bytes = await original(item);
  const meta = await sharp(bytes, { limitInputPixels: 24000000 }).metadata();
  if (meta.format !== "jpeg" && meta.format !== "webp")
    throw new Error("Unexpected format: " + item.name);
  const widths = voteThumbnailWidths(item.name);
  const parts = [{ name: "original", type: "image/" + meta.format, bytes }];
  for (const width of widths) {
    const small = await sharp(bytes)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer();
    parts.push({ name: variantPart(width), type: "image/jpeg", bytes: small });
    thumbs++;
    thumbBytes += small.length;
  }
  if (args.prepare) return;
  const revision = await mediaRevision(parts);
  const key = refKey(item.name);
  const existing = await r2Request(key);
  const old = existing.ok ? await existing.json() : null;
  if (!existing.ok) await existing.body?.cancel();
  if (old && !old.migratedVersion)
    throw new Error("A live upload owns this path; skipping overwrite: " + item.name);
  const matches = (ref) =>
    ref?.revision === revision &&
    ref.migratedVersion === item.version &&
    JSON.stringify(ref.widths) === JSON.stringify(widths);
  // The pointer was published only after every part passed read-back. A
  // resumed apply can skip it. Verify mode always checks all bytes again.
  if (args.apply && matches(old)) return;
  for (const part of parts) await ensurePart(blobKey(revision, part.name), part);
  if (matches(old)) return;
  if (!args.apply) throw new Error("Unmatched R2 reference: " + item.name);
  const body = JSON.stringify({ revision, widths, originalType: parts[0].type, migratedVersion: item.version });
  const res = await r2Request(key, {
    method: "PUT",
    body,
    headers: {
      "content-type": "application/json",
      ...(old ? { "if-match": existing.headers.get("etag") } : { "if-none-match": "*" }),
    },
  });
  if (!res.ok) throw new Error("R2 reference upload failed: " + item.name);
  await res.arrayBuffer();
  written++;
  const verified = await r2Request(key);
  if (!verified.ok || !matches(await verified.json()))
    throw new Error("Could not verify R2 reference: " + item.name);
}
let next = 0,
  done = 0,
  failure;
await Promise.all(
  Array.from({ length: 5 }, async () => {
    while (!failure && next < manifest.objects.length) {
      const item = manifest.objects[next++];
      try {
        await migrate(item);
      } catch (error) {
        failure = error;
        return;
      }
      if (++done % 40 === 0) console.log(`Verified ${done}/${manifest.objects.length}`);
    }
  }),
);
if (failure) throw failure;
console.log(
  JSON.stringify(
    {
      mode: args.apply ? "apply" : args.verify ? "verify" : "prepare",
      originals: done,
      originalBytes: manifest.objects.reduce((sum, item) => sum + Number(item.size), 0),
      thumbnails: thumbs,
      thumbnailBytes: thumbBytes,
      uniqueR2Blobs: ensured.size,
      written,
    },
    null,
    2,
  ),
);
