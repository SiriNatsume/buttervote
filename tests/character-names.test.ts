import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CharacterOriginalName } from "../components/character-original-name";
import { candidateDisplayName, callingEventDisplayNames, type CandidateCharacterLink } from "../lib/character-names";
import type { ContestCallingEventPayload } from "../lib/contest-calling";

const formal: CandidateCharacterLink = {
  characterId: "character", tournamentEntryId: "entry", characterName: "新名称",
};

test("formal candidate names follow the Character, while independent and exhibition choices retain their names", () => {
  assert.equal(candidateDisplayName("旧参赛名", formal), "新名称");
  assert.equal(candidateDisplayName("旧参赛名", { ...formal, characterName: "再次改名" }), "再次改名");
  assert.equal(candidateDisplayName("独立选项", undefined), "独立选项");
  assert.equal(candidateDisplayName("表演赛选项", { ...formal, tournamentEntryId: null }), "表演赛选项");
  assert.equal(candidateDisplayName("未关联旧选手", { tournamentEntryId: "entry", characterId: null, characterName: null }), "未关联旧选手");
});

test("calling presentations use current names without changing recorded names, scores or positions", () => {
  const event: ContestCallingEventPayload = {
    sequence: 2, phase: "base", candidateId: "candidate", deltaScore: 1,
    candidateSnapshot: { candidateId: "candidate", name: "旧参赛名", description: null, imagePath: null, nominatorDisplayName: null },
    scores: [
      { candidateId: "candidate", name: "旧参赛名", score: 10, position: 1, isCurrent: true, imagePath: null },
      { candidateId: "exhibition", name: "独立选项", score: 10, position: 2, isCurrent: false, imagePath: null },
    ],
    metadata: { voteId: "vote", basePoints: 1, loveVoteWeight: null, phaseStep: null, phaseTotal: null, label: "" },
  };
  const displayed = callingEventDisplayNames(event, new Map([["candidate", formal]]))!;
  assert.equal(displayed.candidateSnapshot.name, "新名称");
  assert.deepEqual(displayed.scores, [{ ...event.scores[0], name: "新名称" }, event.scores[1]]);
  assert.equal(event.candidateSnapshot.name, "旧参赛名");
  assert.equal(event.scores[0].name, "旧参赛名");
  assert.equal(callingEventDisplayNames(null, new Map()), null);
});

test("Japanese originals render independently of the display name, including kanji-only names", () => {
  const render = (displayName: string, original: string | null) => renderToStaticMarkup(createElement("div", {},
    createElement("strong", {}, displayName), createElement(CharacterOriginalName, { name: original })));
  assert.match(render("綾地寧々", "綾地寧々"), /<strong>綾地寧々<\/strong><span lang="ja">綾地寧々<\/span>/);
  assert.match(render("绫地宁宁", "綾地 寧々"), /<span lang="ja">綾地 寧々<\/span>/);
  assert.match(render("夏目蓝", "夏目藍"), /lang="ja">夏目藍/);
  assert.equal(render("角色", null), "<div><strong>角色</strong></div>");
  assert.equal(render("角色", "  "), "<div><strong>角色</strong></div>");
  assert.match(render("角色", "Rebecca"), /<span>Rebecca<\/span>/);
});
