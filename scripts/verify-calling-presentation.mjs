import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

// Exercise actual Server Actions, page rendering, RLS and PNG export on loopback only.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const origin = process.env.LOCAL_APP_ORIGIN ?? "http://127.0.0.1:3012";
for (const value of [url, origin]) assert.ok(value && ["localhost", "127.0.0.1"].includes(new URL(value).hostname), "Local services only");
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth:{persistSession:false,autoRefreshToken:false} });
const guest = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth:{persistSession:false,autoRefreshToken:false} });
const require = createRequire(import.meta.url);
const { encodeReply } = require("next/dist/compiled/react-server-dom-webpack/client.node");
const manifestPath = ".local/calling-presentation-fixture.json";
const cleanupOnly = process.argv.includes("--cleanup");
const keep = process.argv.includes("--keep-fixture");
const fixture = cleanupOnly ? JSON.parse(readFileSync(manifestPath, "utf8")) : {
  group:randomUUID(), contest:randomUUID(), candidates:[randomUUID(), randomUUID()], users:[], password:randomUUID(),
};
async function data(label, query) {
  const response = await query;
  if (response.error) throw new Error(`${label}: ${response.error.message}`);
  return response.data;
}
async function cleanup() {
  if (fixture.images?.length) {
    assert.ok(fixture.images.every((key)=>key.startsWith(`calling-presentation/${fixture.group}/`)));
    await data("remove test avatars",service.storage.from("vote-images").remove(fixture.images));
  }
  await data("remove test contest", service.from("contests").delete().eq("id", fixture.contest));
  await data("remove test group", service.from("contest_groups").delete().eq("id", fixture.group));
  for (const user of fixture.users) {
    assert.ok(user.email.startsWith(`calling-presentation-${fixture.group}-`));
    const result = await service.auth.admin.deleteUser(user.id);
    if (result.error && result.error.status !== 404) throw result.error;
    await data("remove test profile", service.from("profiles").delete().eq("id", user.id).eq("email", user.email));
  }
  assert.equal((await data("verify cleanup", service.from("contests").select("id").eq("id",fixture.contest))).length,0);
  console.log("Calling presentation fixtures cleaned up.");
}
if (cleanupOnly) {
  await cleanup();
} else {
  mkdirSync(".local", {recursive:true});
  const jar = new Map();
  const auth = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:(rows)=>rows.forEach(({name,value})=>jar.set(name,value))},
  });
  const cookie = () => Array.from(jar,([name,value])=>`${name}=${value}`).join("; ");
  const pageUrl = `${origin}/contests/${fixture.contest}/results`;
  let passed = false;
  async function state() {
    return (await data("session", service.from("contest_calling_sessions").select("*").eq("contest_id",fixture.contest)
      .is("archived_at",null).order("created_at",{ascending:false}).limit(1)))[0];
  }
  async function action(exportedName, values) {
    // A page request compiles the action before reading the dev manifest.
    const page = await fetch(pageUrl, {headers:{cookie:cookie()},signal:AbortSignal.timeout(30000)});
    assert.equal(page.status,200);
    await page.text();
    const manifest = JSON.parse(readFileSync(".next/dev/server/server-reference-manifest.json","utf8"));
    let actionId;
    for (const entry of Object.values(manifest.node ?? {})) for (const worker of Object.values(entry.workers ?? {})) {
      const encoded = worker.moduleId.split("?actions=")[1]?.split("&")[0];
      if (!encoded) continue;
      for (const [,actions] of JSON.parse(decodeURIComponent(encoded))) actionId ??= actions.find((item)=>item.exportedName===exportedName)?.id;
    }
    assert.ok(actionId, `Missing action ${exportedName}`);
    const form = new FormData();
    for (const [key,value] of Object.entries(values)) form.set(key,String(value));
    const response = await fetch(pageUrl, {method:"POST",headers:{"Next-Action":actionId,accept:"text/x-component",origin,cookie:cookie()},
      body:await encodeReply([form]),signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200);
    const result = (await response.text()).split("\n").map((line)=>line.match(/^\w+:(\{"ok":.*\})$/)?.[1]).find(Boolean);
    assert.ok(result,"Missing action result");
    const parsed = JSON.parse(result);
    assert.equal(parsed.ok,true,parsed.error);
    return parsed;
  }
  const generate = () => action("generateContestCallingSessionAction",{contestId:fixture.contest,seed:"love-phase-zero",autoIntervalSeconds:2});
  const control = async (intent,extra={}) => action("controlContestCallingSessionAction",{sessionId:(await state()).id,intent,...extra});
  async function verifyZero() {
    const current = await state();
    assert.equal(current.current_step,4);
    assert.equal(current.metadata.lovePhaseReady,true);
    const events = await data("guest revealed events",guest.from("contest_calling_events").select("phase,scores")
      .eq("session_id",current.id).order("sequence"));
    assert.equal(events.length,4);
    assert.ok(events.every((event)=>event.phase==="base"));
    assert.equal(events.at(-1).scores.reduce((sum,score)=>sum+score.score,0),4);
    const page = await fetch(pageUrl,{signal:AbortSignal.timeout(30000)});
    const html = await page.text();
    const visible = html.replace(/<script[\s\S]*?<\/script>/g,"").replace(/<[^>]+>/g,"");
    assert.match(visible,/真爱票第 0 张 \/ 共 2 张/);
    assert.doesNotMatch(visible,/\+1|\+2|基础唱票/);
    assert.match(visible,/亚托莉/);
    assert.match(visible,/明月栞那/);
    const future = await fetch(`${origin}/api/contests/${fixture.contest}/calling-image?step=5`,{signal:AbortSignal.timeout(30000)});
    assert.equal(future.status,404);
    return current;
  }
  async function png(filename) {
    const current = await state();
    const response = await fetch(`${origin}/api/contests/${fixture.contest}/calling-image?sessionId=${current.id}&step=${current.current_step}`,{signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200);
    assert.equal(response.headers.get("cache-control"),"no-store");
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(1,4).toString(),"PNG");
    writeFileSync(`.local/${filename}.png`,bytes);
    return bytes;
  }
  try {
    for (const role of ["admin","user"]) {
      const email = `calling-presentation-${fixture.group}-${role}@buttervote.local`;
      const user = await data("create QA identity",service.auth.admin.createUser({email,password:fixture.password,email_confirm:true}));
      fixture.users.push({id:user.user.id,email,role});
      writeFileSync(manifestPath,JSON.stringify(fixture,null,2));
      await data("set QA role",service.from("profiles").update({role}).eq("id",user.user.id));
    }
    await data("create group",service.from("contest_groups").insert({id:fixture.group,name:"唱票展示验证",love_vote_weight:3}));
    await data("create contest",service.from("contests").insert({id:fixture.contest,group_id:fixture.group,title:"正赛 · 第 03 场",vote_type:"single",status:"closed",closed_result_visibility:"admin_only"}));
    await data("create candidates",service.from("candidates").insert(fixture.candidates.map((id,index)=>({id,contest_id:fixture.contest,name:index?"明月栞那":"亚托莉",is_active:true}))));
    const votes = [0,1,0,1].map((index,i)=>({id:randomUUID(),contest_id:fixture.contest,voter_id:i<2?fixture.users[i].id:null,
      payload:{candidateId:fixture.candidates[index]},created_at:new Date(Date.UTC(2026,11,1,0,i)).toISOString()}));
    await data("votes",service.from("votes").insert(votes));
    await data("love allocations",service.from("love_vote_allocations").insert(votes.slice(0,2).map((vote,index)=>({
      group_id:fixture.group,contest_id:fixture.contest,vote_id:vote.id,voter_id:vote.voter_id,candidate_id:fixture.candidates[index],
    }))));
    await data("admin login",auth.auth.signInWithPassword({email:fixture.users[0].email,password:fixture.password}));
    await generate();
    await control("love_start");
    await verifyZero();
    const zero = await png("calling-love-zero-actual");
    console.log("PASS jump from opening: base totals, love 0/N, no ballot, no future image access");
    await control("resume");
    await verifyZero();
    await control("next");
    assert.equal((await state()).current_step,5);
    const first = await png("calling-love-first-actual");
    assert.ok(!zero.equals(first));
    await control("previous");
    await verifyZero();
    console.log("PASS first love reveal and rewind to love zero");
    await control("previous");
    await control("next");
    assert.equal((await state()).metadata.lovePhaseReady,false);
    const lastBase = await png("calling-base-last-actual");
    await control("love_start");
    await verifyZero();
    assert.ok(!zero.equals(lastBase));
    console.log("PASS jump at same global step replaces the last ordinary ballot display");
    await control("next",{source:"auto"});
    await verifyZero();
    await control("auto",{autoIntervalSeconds:2});
    await control("next",{source:"auto"});
    assert.equal((await state()).current_step,5);
    console.log("PASS stale timer cannot leave paused zero; deliberate autoplay reveals love #1");
    await control("next",{source:"auto"});
    assert.equal((await state()).status,"completed");
    assert.equal((await data("publication",service.from("contests").select("status").eq("id",fixture.contest).single())).status,"published");
    await generate();
    await control("start");
    await control("next");
    await control("next");
    await control("auto",{autoIntervalSeconds:2});
    await control("next",{source:"auto"});
    await control("next",{source:"auto"});
    await verifyZero();
    console.log("PASS automatic base/love boundary pauses at love zero; completion publishes results");
    passed = true;
    if (keep) console.log(`Fixture retained: ${pageUrl}`);
  } finally {
    await auth.auth.signOut();
    if (!keep || !passed) await cleanup();
  }
}
