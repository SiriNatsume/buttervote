import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildContestCallingEvents, getContestCallingDisplayState, getContestCallingPhaseProgress,
  isContestCallingLoveReady, withContestCallingLoveReady,
} from "../lib/contest-calling.ts";
import { buildContestCallingSvg } from "../lib/contest-calling-layout.ts";

const candidates = ["b", "a"].map((id) => ({
  id, name: id === "a" ? "亚托莉" : "明月栞那", image_path: null,
  description: null, nominator_display_name: null, is_active: true,
}));
const events = buildContestCallingEvents({
  voteType: "single", candidates, seed: "phase-zero",
  votes: ["a", "b", "a", "b"].map((candidateId, i) => ({
    id: `vote-${i}`, contest_id: "contest", voter_id: `voter-${i}`,
    payload: { candidateId }, created_at: `2026-12-01T00:0${i}:00.000Z`,
  })),
  loveAllocations: [{ vote_id: "vote-0", candidate_id: "a" }, { vote_id: "vote-1", candidate_id: "b" }],
  loveVoteWeight: 3,
});
const metadata = { baseEventCount: 4, loveBonusEventCount: 2, duelCandidateIds: ["b", "a"] };
const readyMetadata = withContestCallingLoveReady(metadata, true);
const options = {
  contestTitle: "正赛 · 第 03 场", sessionStatus: "paused", currentStep: 4, totalSteps: 6,
  event: events[3], sessionMetadata: readyMetadata,
};

test("love phase zero retains every base point and hides the last ballot and its highlight", () => {
  const display = getContestCallingDisplayState(options);
  assert.equal(display.currentEvent, null);
  assert.ok(display.loveReady);
  assert.deepEqual(display.phaseProgress, { phase: "love_bonus", phaseStep: 0, phaseTotal: 2 });
  assert.deepEqual(Object.fromEntries(display.scores.map((score) => [score.candidateId, score.score])), { a: 2, b: 2 });
  assert.ok(display.scores.every((score) => !score.isCurrent));
  assert.ok(events[3].scores.some((score) => score.isCurrent), "must not mutate the stored snapshot");
  assert.deepEqual(getContestCallingPhaseProgress(readyMetadata, 4), display.phaseProgress);
  assert.deepEqual(getContestCallingPhaseProgress(metadata, 4), { phase: "base", phaseStep: 4, phaseTotal: 4 });
});

test("first love ballot reveals only its extra points; rewind and old metadata retain normal semantics", () => {
  const display = getContestCallingDisplayState({ ...options, currentStep: 5, event: events[4],
    sessionMetadata: withContestCallingLoveReady(readyMetadata, false) });
  assert.equal(display.currentEvent?.deltaScore, 2);
  assert.equal(display.scores.reduce((sum, score) => sum + score.score, 0), 6);
  assert.deepEqual(display.phaseProgress, { phase: "love_bonus", phaseStep: 1, phaseTotal: 2 });
  assert.equal(isContestCallingLoveReady(readyMetadata, 3), false);
  assert.equal(isContestCallingLoveReady(readyMetadata, 5), false);
  assert.equal(isContestCallingLoveReady({ baseEventCount: 4, loveBonusEventCount: 0, lovePhaseReady: true }, 4), false);
  assert.equal(getContestCallingDisplayState({ ...options, sessionMetadata: metadata }).currentEvent, events[3]);
});

test("share image at love zero contains scores and zero progress without add-points content", () => {
  const svg = buildContestCallingSvg(options);
  assert.match(svg, /真爱票 0 \/ 2/);
  assert.equal((svg.match(/>2<\/text>/g) ?? []).length, 2);
  assert.doesNotMatch(svg, /本张|\+1|\+2|data-current="true"/);
  assert.doesNotMatch(svg, /BUTTER VOTE|唱票现场|仅展示|稍后揭晓|样式预览/);
  const first = buildContestCallingSvg({ ...options, currentStep: 5, event: events[4] });
  assert.match(first, /真爱票 1 \/ 2/);
  assert.match(first, /本张额外加分/);
  assert.match(first, />\+2<\/text>/);
  assert.equal((first.match(/data-current="true"/g) ?? []).length, 1);
});

test("duel seats remain fixed across lead changes and work for historical sessions", () => {
  const first = buildContestCallingSvg({ ...options, currentStep: 1, event: events[0] });
  const later = buildContestCallingSvg({ ...options, currentStep: 5, event: events[4] });
  for (const svg of [first, later]) assert.ok(svg.indexOf('data-candidate-id="b"') < svg.indexOf('data-candidate-id="a"'));
  for (const event of [events[0], events[4]]) {
    const svg = buildContestCallingSvg({ ...options, currentStep: event.sequence, event, sessionMetadata: null });
    assert.ok(svg.indexOf('data-candidate-id="a"') < svg.indexOf('data-candidate-id="b"'));
  }
});

test("opening uses zero scores, completion removes ballot highlights, and non-duels keep a scoreboard", () => {
  const opening = buildContestCallingSvg({ ...options, currentStep: 0, event: null, candidates });
  assert.equal((opening.match(/>0<\/text>/g) ?? []).length, 2);
  assert.doesNotMatch(opening, /本张|data-current="true"/);
  const complete = buildContestCallingSvg({ ...options, currentStep: 6, event: events[5], sessionStatus: "completed" });
  assert.match(complete, /唱票完成/);
  assert.doesNotMatch(complete, /本张|data-current="true"/);
  const multi = buildContestCallingSvg({ ...options, event: { ...events[3],
    scores: [...events[3].scores, { candidateId:"c", name:"第三位", imagePath:null, score:0, position:3, isCurrent:false }] } });
  assert.match(multi, /普通票累计分/);
  assert.match(multi, /第三位/);
  assert.doesNotMatch(multi, /\+1|\+2/);
});

test("page at love zero agrees with export and hides the last base ballot", async (t) => {
  for (const [key, value] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321", NEXT_PUBLIC_SUPABASE_ANON_KEY:"fixture-public-key" })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const { ContestCallingStage } = await import("../components/contest-calling-stage.tsx");
  const html = renderToStaticMarkup(createElement(ContestCallingStage, {
    contestId:"contest", contestTitle:options.contestTitle,
    session:{id:"session",status:"paused",current_step:4,total_steps:6,play_mode:"manual",auto_interval_seconds:5,metadata:readyMetadata},
    event:events[3],
  }));
  assert.match(html, /真爱票第 0 张 \/ 共 2 张/);
  assert.match(html, /等待揭晓第一张真爱票/);
  assert.match(html, /亚托莉/);
  assert.match(html, /明月栞那/);
  assert.doesNotMatch(html, /\+1|\+2|基础唱票/);
});

test("long text and large fractional scores are escaped and fitted in the export", () => {
  const svg = buildContestCallingSvg({ ...options,
    contestTitle: '<script>"&' + "超长活动标题".repeat(20),
    event:{...events[3],scores:events[3].scores.map((score) => ({...score,
      name:'<script>"&' + "超长角色名称".repeat(12),score:12345678.125}))},
  });
  assert.doesNotMatch(svg, /<script>|NaN|Infinity/);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /12345678\.125/);
  assert.match(svg, /…/);
});
