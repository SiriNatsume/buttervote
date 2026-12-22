// Local-only coverage for the Result-backed Hall of Fame, admin API and public page.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { assertLoopbackUrl } from "./local-supabase.mjs";

const api = assertLoopbackUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
const base = assertLoopbackUrl(process.env.HALL_JOURNEY_TEST_BASE_URL ?? "http://localhost:3000");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(api.href, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const anon = createClient(api.href, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
const runId = randomUUID();
const title = `Hall verification ${runId}`;
const ids = Object.fromEntries(["page", "group", "tournament", "poll", "candidate", "entry", "result", "groupResult", "first", "second"].map(key => [key, randomUUID()]));
const slug = `journey-${runId}`;
const sessions = [];
let imagePath = `${ids.result}/${randomUUID()}.jpg`;
const webp = new Blob([Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64")], { type: "image/webp" });

function sql(query) {
  if (process.env.HALL_JOURNEY_TEST_PSQL) {
    return execFileSync(process.env.HALL_JOURNEY_TEST_PSQL, ["-X", "-w", "-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"],
      { input: query, encoding: "utf8", env: { ...process.env, PGPASSWORD: "postgres", PGCLIENTENCODING: "UTF8" } });
  }
  return execFileSync("docker", ["exec", "-i", "supabase_db_butter-vote-local", "psql", "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: query, encoding: "utf8" });
}
async function data(query) {
  const result = await query;
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
async function session(email) {
  const profile = await data(db.from("profiles").select("id").eq("email", email).single());
  const token = randomUUID();
  const id = randomUUID();
  await data(db.from("app_sessions").insert({
    id, profile_id: profile.id,
    session_token_hash: createHash("sha256").update(token).digest("hex"),
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  }));
  sessions.push(id);
  return `${process.env.APP_SESSION_COOKIE_NAME || "app_session"}=${token}`;
}
async function save(cookie, fields = {}, upload = false) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    resultId: ids.result, reviewedCharacterId: ids.first, titleOverride: "",
    useResultPoster: upload ? "false" : "true", ...fields,
  })) form.set(key, value);
  if (upload) {
    form.set("poster", webp, "poster.webp");
    form.set("thumbnail", webp, "thumbnail.webp");
  }
  return fetch(new URL("/api/admin/hall-of-fame", base), {
    method: "POST", headers: cookie ? { Cookie: cookie } : {}, body: form,
  });
}
async function page(path, cookie) {
  const response = await fetch(new URL(path, base), { headers: cookie ? { Cookie: cookie } : {} });
  assert.equal(response.status, 200, path);
  return response.text();
}
async function ok(response) {
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  return body;
}
async function publicEntry(resultId = ids.result) {
  const rows = await data(anon.rpc("get_public_hall_of_fame"));
  return rows.find(row => row.result_id === resultId);
}
async function currentResult() {
  return data(db.from("results").select("revision,status").eq("id", ids.result).single());
}
async function uploadResultPoster(cookie, jpeg) {
  const form = new FormData();
  form.set("revision", String((await currentResult()).revision));
  form.set("file", new Blob([jpeg], { type: "image/jpeg" }), "result.jpg");
  return fetch(new URL(`/api/results/${ids.result}/image`, base), {
    method: "POST", headers: { Cookie: cookie, Origin: base.origin }, body: form,
  });
}
async function publication(publish) {
  await data(db.rpc("set_result_publication", {
    p_result_id: ids.result, p_revision: (await currentResult()).revision, p_publish: publish,
  }));
}
async function standings(firstRank, secondRank, name = title) {
  await data(db.rpc("save_result", {
    p_result_id: ids.result, p_revision: (await currentResult()).revision, p_title: name,
    p_event_date: null, p_page_id: ids.page,
    p_placements: [
      { character_id: ids.first, rank_from: firstRank[0], rank_to: firstRank[1] },
      { character_id: ids.second, rank_from: secondRank[0], rank_to: secondRank[1] },
    ],
  }));
}

try {
  sql(`begin;
    insert into public.characters(id,name_zh,metadata) values
      ('${ids.first}','First ${runId}','{"works":[{"name":"First work","display_order":2},{"name":"Hidden work"}],"custom_display_works":[{"name":"First custom","display_order":1}],"voice_actors":[]}'),
      ('${ids.second}','Second ${runId}','{"works":[{"name":"Second work"}],"voice_actors":[]}');
    insert into public.site_pages(id,title,slug,visibility,content_markdown)
      values ('${ids.page}','${title}','${slug}','public','## Journey');
    insert into public.results(id,title,page_id) values ('${ids.result}','${title}','${ids.page}');
    -- Sort more than one response page before the linked Result to exercise
    -- the same pagination path used by the admin editor.
    insert into public.results(title)
      select 'AAA Hall pagination ${runId} ' || n from generate_series(1,1001) n;
    insert into public.result_placements(result_id,character_id,rank_from,rank_to) values
      ('${ids.result}','${ids.first}',1,1), ('${ids.result}','${ids.second}',2,2);
    insert into public.contest_groups(id,name) values ('${ids.group}','${title} group');
    insert into public.tournaments(id,name,status) values ('${ids.tournament}','${title} tournament','completed');
    insert into public.tournament_stages(tournament_id,kind,group_id,sequence)
      values ('${ids.tournament}','screening','${ids.group}',1);
    insert into public.contest_group_homepage_settings(contest_group_id,featured_tournament_id,show_final_result)
      values ('${ids.group}','${ids.tournament}',true)
      on conflict(contest_group_id) do update set featured_tournament_id=excluded.featured_tournament_id,show_final_result=true;
    insert into public.contests(id,title,group_id,status,vote_type,max_choices)
      values ('${ids.poll}','${title} contest','${ids.group}','published','multiple',3);
    update public.tournament_stages set contest_id='${ids.poll}' where tournament_id='${ids.tournament}' and kind='screening';
    insert into public.candidates(id,contest_id,name) values ('${ids.candidate}','${ids.poll}','Fixture entrant');
    insert into public.tournament_entries(id,tournament_id,root_candidate_id,character_id,status)
      values ('${ids.entry}','${ids.tournament}','${ids.candidate}','${ids.first}','champion');
    update public.candidates set tournament_entry_id='${ids.entry}' where id='${ids.candidate}';
    insert into public.candidates(contest_id,name) values ('${ids.poll}','Fixture opponent A'), ('${ids.poll}','Fixture opponent B');
    insert into public.votes(contest_id,payload) values ('${ids.poll}',jsonb_build_object('candidateIds',jsonb_build_array('${ids.candidate}')));
    insert into public.results(id,title,tournament_id,status,published_at)
      values ('${ids.groupResult}','${title} group result','${ids.tournament}','published',now());
    insert into public.result_placements(result_id,tournament_entry_id,rank_from,rank_to)
      values ('${ids.groupResult}','${ids.entry}',1,1);
    commit;`);

  const adminCookie = await session("admin@buttervote.local");
  const userCookie = await session("user@buttervote.local");
  assert.equal((await save(null)).status, 403);
  assert.equal((await save(userCookie)).status, 403);
  assert.equal((await save(adminCookie, { resultId: randomUUID() })).status, 400);
  assert.equal((await anon.rpc("get_hall_of_fame_result_options")).error?.code, "42501");
  assert.equal((await anon.from("hall_of_fame_entries").select("id")).error?.code, "42501");

  const historicalJourney = [{ stage: "Screening", opponentCharacterId: null, score: "32 points · 1st/12" }, { stage: "Final", opponentCharacterId: ids.second, score: "64 : 32" }];
  const championCommentary = `Champion commentary ${runId}`;
  assert.equal((await save(adminCookie, { historicalJourney: "invalid" })).status, 400);
  const draft = await ok(await save(adminCookie, { historicalJourney: JSON.stringify(historicalJourney), championCommentary }));
  assert.match(draft.warning, /最终排名未发布/);
  assert.match(draft.warning, /缺少海报/);
  const entry = await data(db.from("hall_of_fame_entries").select("id,poster_path,result_id").eq("result_id", ids.result).single());
  assert.equal(entry.poster_path, null);
  assert.equal(await publicEntry(), undefined);
  assert.equal((await save(adminCookie)).status, 409);
  const adminDraft = await page("/admin/hall-of-fame", adminCookie);
  assert.ok(adminDraft.includes(title), "the linked Result beyond the first response page must remain available");
  assert.ok(adminDraft.includes("最终排名未发布") && adminDraft.includes("缺少海报"));

  await publication(true);
  assert.equal(await publicEntry(), undefined);
  const jpeg = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#e0c8a0" } }).jpeg().toBuffer();
  await data(db.storage.from("result-images").upload(imagePath, jpeg, { contentType: "image/jpeg" }));
  await data(db.from("results").update({ image_path: imagePath, revision: (await currentResult()).revision + 1 }).eq("id", ids.result));
  let visible = await publicEntry();
  assert.equal(visible.character_id, ids.first);
  assert.deepEqual(visible.work_names, ["First custom", "First work"]);
  assert.deepEqual((await data(anon.rpc("get_published_result", { p_result_id: ids.result }))).placements[0].work_names,
    ["First custom", "First work"]);
  assert.equal(visible.poster_path, null);
  assert.equal(visible.result_has_image, true);
  assert.deepEqual(visible.historical_journey, historicalJourney);
  assert.equal(visible.champion_commentary, championCommentary);
  assert.deepEqual((await (await fetch(new URL(`/api/hall-of-fame/${entry.id}/journey`, base))).json()).items, [
    { ...historicalJourney[1], opponent: `Second ${runId}` }, { ...historicalJourney[0], opponent: "" },
  ]);
  const fallback = await page("/hall-of-fame");
  assert.ok(fallback.includes(`/api/results/${ids.result}/image?v=`));
  assert.ok(fallback.includes(`href="/characters/${ids.first}"`));
  assert.ok(fallback.includes(`/pages/${slug}`));
  assert.equal((await fetch(new URL(`/api/results/${ids.result}/image`, base))).status, 200);
  // A dangling storage path is not an effective poster.
  await data(db.storage.from("result-images").remove([imagePath]));
  assert.equal(await publicEntry(), undefined);
  await data(db.storage.from("result-images").upload(imagePath, jpeg, { contentType: "image/jpeg" }));
  assert.ok(await publicEntry());
  // Previously stored 900x1200 posters remain readable. New uploads require
  // 1500x2000 and can exceed the previous 1 MiB Storage limit.
  assert.equal((await uploadResultPoster(adminCookie, jpeg)).status, 400);
  const largerPoster = await sharp(randomBytes(1500 * 2000 * 3), {
    raw: { width: 1500, height: 2000, channels: 3 },
  }).jpeg({ quality: 82 }).toBuffer();
  assert.ok(largerPoster.length > 1024 * 1024 && largerPoster.length <= 3 * 1024 * 1024);
  await ok(await uploadResultPoster(adminCookie, largerPoster));
  imagePath = (await data(db.from("results").select("image_path").eq("id", ids.result).single())).image_path;
  const updatedPoster = await fetch(new URL(`/api/results/${ids.result}/image`, base));
  assert.equal(updatedPoster.status, 200);
  const metadata = await sharp(Buffer.from(await updatedPoster.arrayBuffer())).metadata();
  assert.equal(metadata.width, 1500);
  assert.equal(metadata.height, 2000);
  assert.ok(await publicEntry());

  await ok(await save(adminCookie, { entryId: entry.id, titleOverride: "Curated " + title }, true));
  visible = await publicEntry();
  const uploaded = visible.poster_path;
  assert.ok(uploaded);
  assert.equal(visible.event_title, "Curated " + title);
  await ok(await save(adminCookie, { entryId: entry.id }));
  assert.equal((await publicEntry()).poster_path, null);
  assert.equal((await db.storage.from("hall-of-fame-posters").download(uploaded)).error !== null, true);
  await ok(await save(adminCookie, { entryId: entry.id }, true));
  const missingManual = (await publicEntry()).poster_path;
  await data(db.storage.from("hall-of-fame-posters").remove([missingManual]));
  assert.equal((await publicEntry()).poster_path, null);
  assert.ok((await page("/admin/hall-of-fame", adminCookie)).includes("手动海报文件缺失"));
  await ok(await save(adminCookie, { entryId: entry.id }));

  await publication(false);
  assert.equal(await publicEntry(), undefined);
  assert.ok(!(await page("/hall-of-fame", adminCookie)).includes(`href="/characters/${ids.first}"`));
  await publication(true);
  assert.ok(await publicEntry());

  await standings([2, 2], [1, 1], "Renamed " + title);
  assert.equal(await publicEntry(), undefined);
  assert.ok((await page("/admin/hall-of-fame", adminCookie)).includes("请检查手动海报及夺冠资料"));
  assert.equal((await save(adminCookie, { entryId: entry.id })).status, 409);
  await ok(await save(adminCookie, { entryId: entry.id, reviewedCharacterId: ids.second }));
  assert.equal((await publicEntry()).character_id, ids.second);
  assert.deepEqual((await publicEntry()).work_names, ["Second work"]);
  assert.deepEqual((await publicEntry()).historical_journey, []);
  assert.equal((await publicEntry()).champion_commentary, "");
  assert.equal((await publicEntry()).event_title, "Renamed " + title);
  await standings([1, 2], [1, 2]);
  assert.equal(await publicEntry(), undefined);
  assert.ok((await page("/admin/hall-of-fame", adminCookie)).includes("并列第一"));
  await standings([2, 2], [1, 1]);
  assert.ok(await publicEntry());

  const renamedSlug = `renamed-${slug}`;
  await data(db.from("site_pages").update({ slug: renamedSlug }).eq("id", ids.page));
  assert.ok((await page("/hall-of-fame")).includes(`/pages/${renamedSlug}`));
  await data(db.from("site_pages").update({ visibility: "admin_only" }).eq("id", ids.page));
  for (const cookie of [null, userCookie, adminCookie]) {
    assert.ok(!(await page("/hall-of-fame", cookie)).includes(renamedSlug));
  }
  assert.ok(await publicEntry());
  await data(db.from("site_pages").delete().eq("id", ids.page));
  assert.equal((await publicEntry()).page_slug, null);

  assert.equal((await save(adminCookie, { resultId: ids.groupResult, historicalJourney: JSON.stringify(historicalJourney) }, true)).status, 400);
  await ok(await save(adminCookie, { resultId: ids.groupResult }, true));
  const groupEntry = await publicEntry(ids.groupResult);
  assert.equal(groupEntry.character_id, ids.first);
  assert.equal(groupEntry.homepage_group_id, ids.group);
  assert.ok((await page("/hall-of-fame")).includes(`/groups/${ids.group}`));
  const journeyUrl = new URL(`/api/hall-of-fame/${groupEntry.id}/journey`, base);
  const systemJourney = await fetch(journeyUrl);
  assert.equal(systemJourney.status, 200);
  assert.deepEqual((await systemJourney.json()).items, [{ stage: "海选赛", opponent: "", opponentCharacterId: null, score: "1 分 · 1st/3" }]);
  await data(db.from("contests").update({ status: "closed", closed_result_visibility: "admin_only" }).eq("id", ids.poll));
  assert.deepEqual((await (await fetch(journeyUrl)).json()).items, []);
  assert.ok(await publicEntry(ids.groupResult), "Result publication is independent of source poll visibility");

  console.log("Hall of Fame verification passed: authorization, draft and poster eligibility, unique champions, duplicate results, title and poster overrides, automatic withdrawal, champion review, public journey visibility and group results.");
} finally {
  const entries = await data(db.from("hall_of_fame_entries").select("id,poster_path,thumbnail_path").in("result_id", [ids.result, ids.groupResult]));
  const paths = entries.flatMap(row => [row.poster_path, row.thumbnail_path]).filter(Boolean);
  if (paths.length) await data(db.storage.from("hall-of-fame-posters").remove(paths));
  await db.storage.from("result-images").remove([imagePath]);
  sql(`begin;
    delete from public.hall_of_fame_entries where result_id in ('${ids.result}','${ids.groupResult}');
    delete from public.results where id in ('${ids.result}','${ids.groupResult}');
    delete from public.results where title like 'AAA Hall pagination ${runId} %';
    delete from public.tournament_entries where id='${ids.entry}';
    delete from public.candidates where id='${ids.candidate}';
    delete from public.contests where id='${ids.poll}';
    delete from public.contest_group_homepage_settings where contest_group_id='${ids.group}';
    delete from public.tournaments where id='${ids.tournament}';
    delete from public.contest_groups where id='${ids.group}';
    delete from public.site_pages where id='${ids.page}';
    delete from public.characters where id in ('${ids.first}','${ids.second}');
    commit;`);
  if (sessions.length) await data(db.from("app_sessions").delete().in("id", sessions));
}
