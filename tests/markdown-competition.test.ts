import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { stringify } from "yaml";
import { MarkdownRenderer } from "../components/markdown-renderer";
import { resolveTournamentMatchPresentation } from "../components/tournament-match-tooltip";
import { parseCompetitionMarkup, type CompetitionCharacters } from "../lib/markdown-competition";

const ids = Array.from({ length: 16 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
const characters: CompetitionCharacters = Object.fromEntries(ids.map((id, index) => [id, {
  id, name: `角色${index + 1}`, imageUrl: null, works: [`作品${index + 1}`],
}]));
const fence = (language: string, data: unknown) => "\x60\x60\x60" + language + "\n" + stringify(data) + "\x60\x60\x60";
function duel(id: string, left: string, right: string) {
  return {
    id, title: id, participants: [
      { character: left, score: 38, normalVotes: 26, loveVotes: 6, outcome: "winner" },
      { character: right, score: 38, normalVotes: 36, loveVotes: 1, outcome: "eliminated" },
    ],
    loveVoteWeight: 2,
    note: "同分，按历史赛制决定晋级。",
  };
}

function fixture() {
  const roundOf16 = Array.from({ length: 8 }, (_, i) => duel(`ro16-${i + 1}`, ids[i * 2], ids[i * 2 + 1]));
  const quarterfinal = Array.from({ length: 4 }, (_, i) => duel(`qf-${i + 1}`, ids[i * 4], ids[i * 4 + 2]));
  const semifinal = Array.from({ length: 2 }, (_, i) => duel(`sf-${i + 1}`, ids[i * 8], ids[i * 8 + 4]));
  const final = duel("final", ids[0], ids[8]);
  const thirdPlace = duel("third", ids[4], ids[12]);
  const bracket = { title: "历史对阵图", rounds: {
    round_of_16: roundOf16.map(match => match.id),
    quarterfinal: quarterfinal.map(match => match.id),
    semifinal: semifinal.map(match => match.id),
    final: [final.id],
    third_place: [thirdPlace.id],
  } };
  const matches = [...roundOf16, ...quarterfinal, ...semifinal, final, thirdPlace];
  return { bracket, matches };
}

test("a full historical bracket resolves forward references and renders the same match definitions", () => {
  const { bracket, matches } = fixture();
  const firstMatch = matches[0];
  matches[0] = { ...firstMatch, participants: firstMatch.participants.map(row => ({ ...row, name: "历史参赛快照" })) };
  const source = [fence("bracket", bracket), ...matches.map(match => fence("match", match))].join("\n\n");
  const markup = parseCompetitionMarkup(source);
  assert.equal(markup.matches.size, 16);
  assert.equal(markup.characterIds.length, 16);
  assert.ok([...markup.blocks.values()].every(block => !block.error));
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { source, competitionCharacters: characters }));
  assert.match(html, /历史对阵图/);
  assert.match(html, /冠军/);
  assert.match(html, /季军赛/);
  assert.match(html, /data-bracket-round="round_of_16"/);
  assert.match(html, /var\(--bracket-match-column-width, 232px\)/);
  assert.equal((html.match(/aria-label="final"/g) ?? []).length, 2);
  assert.match(html, new RegExp("/characters/" + ids[0]));
  assert.doesNotMatch(html, /历史赛果暂不可用|\/contests\//);
  assert.doesNotMatch(html, /历史参赛快照/);
});

test("invalid match definitions, duplicate IDs, and invalid bracket connections are rejected", () => {
  const { bracket, matches } = fixture();
  const duplicate = [fence("match", matches[0]), fence("match", matches[0])].join("\n");
  assert.equal([...parseCompetitionMarkup(duplicate).blocks.values()].filter(block => block.error).length, 2);
  const invalid = { ...matches[0], participants: matches[0].participants.map(row => ({ ...row, outcome: "winner" })) };
  assert.match([...parseCompetitionMarkup(fence("match", invalid)).blocks.values()][0].error ?? "", /一名胜者/);
  const changed = { ...bracket, rounds: { ...bracket.rounds, final: ["third"], third_place: ["final"] } };
  const source = [fence("bracket", changed), ...matches.map(match => fence("match", match))].join("\n");
  assert.match([...parseCompetitionMarkup(source).blocks.values()][0].error ?? "", /晋级结果不一致/);
  const missing = renderToStaticMarkup(createElement(MarkdownRenderer, { source: fence("bracket", bracket), preview: true }));
  assert.match(missing, /找不到有效的比赛/);
});

test("grouped matches render in two columns and remain independently referenceable", () => {
  const { bracket, matches } = fixture();
  const placement = {
    ...duel("placement-1", ids[4], ids[12]),
    title: "排位赛 A",
    participants: [
      { character: ids[4], score: 41, outcome: "winner" },
      { character: ids[12], score: 41, outcome: "loser" },
    ],
    note: "同分破平",
  };
  const source = [
    fence("bracket", bracket),
    fence("match", { matches: [...matches.slice(0, 8), placement] }),
    fence("match", { matches: matches.slice(8) }),
  ].join("\n\n");
  const markup = parseCompetitionMarkup(source);
  assert.equal(markup.matches.size, 17);
  assert.equal(markup.characterIds.length, 16);
  assert.ok([...markup.blocks.values()].every(block => !block.error));
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { source, competitionCharacters: characters }));
  assert.equal((html.match(/data-historical-match-list/g) ?? []).length, 2);
  assert.equal((html.match(/data-historical-match-id=/g) ?? []).length, 17);
  assert.equal((html.match(/sm:grid-cols-2/g) ?? []).length, 2);
  assert.equal((html.match(/aria-label="final"/g) ?? []).length, 2);
  assert.equal((html.match(/aria-label="排位赛 A"/g) ?? []).length, 1);
});

test("duplicate IDs inside or across grouped matches invalidate the entire affected block", () => {
  const first = duel("match-1", ids[0], ids[1]);
  const second = duel("match-2", ids[2], ids[3]);
  const duplicateInside = parseCompetitionMarkup(fence("match", { matches: [first, second, structuredClone(first)] }));
  assert.match([...duplicateInside.blocks.values()][0].error ?? "", /比赛 ID 重复/);
  assert.equal(duplicateInside.matches.size, 0);
  const duplicateAcross = parseCompetitionMarkup([
    fence("match", { matches: [first, second] }),
    fence("match", first),
  ].join("\n\n"));
  assert.equal([...duplicateAcross.blocks.values()].filter(block => block.error).length, 2);
  assert.equal(duplicateAcross.matches.size, 0);
});

test("table layouts preserve tied ranks, row order and selected columns while displaying current character names", () => {
  const table = { columns: ["rank", "character", "votes", "note"], participants: [
    { character: ids[1], name: "历史参赛名", rank: "1–2", votes: 30, note: "同票" },
    { character: ids[0], rank: "1–2", votes: 30 },
  ] };
  const swiss = { columns: ["character", "rank", "record", "pts", "sdo", "sao"], participants: [
    { character: ids[0], name: "历史排位名", rank: 1, wins: 3, losses: 0, pts: 3, sdo: 5.5, sao: 6 },
    { character: ids[1], rank: 2, wins: 0, losses: 3, pts: 0, sdo: 1.23456 },
  ] };
  const source = fence("match-table", table) + "\n\n" + fence("swiss-table", swiss);
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { source, competitionCharacters: characters }));
  assert.equal((html.match(/<table/g) ?? []).length, 2);
  assert.equal((html.match(/1–2/g) ?? []).length, 2);
  assert.doesNotMatch(html, /历史参赛名|历史排位名/);
  assert.ok(html.indexOf("角色2") < html.indexOf("角色1"));
  assert.match(html, /3–0/);
  assert.match(html, />3\.000<\/td>/);
  assert.match(html, />5\.500<\/td>/);
  assert.match(html, />6\.000<\/td>/);
  assert.match(html, />0\.000<\/td>/);
  assert.match(html, />1\.235<\/td>/);
  assert.match(html, />—<\/td>/);
  assert.match(html, /SDO/);
  assert.doesNotMatch(html, />作品<|>结果<|历史赛果暂不可用/);
  // A code example in Markdown remains literal and must not load character data.
  const example = "\x60\x60\x60\x60markdown\n" + fence("match-table", table) + "\n\x60\x60\x60\x60";
  assert.equal(parseCompetitionMarkup(example).characterIds.length, 0);
});

test("competition tables display works beneath the linked character and distinguish wildcard and eliminated outcomes", () => {
  const rows = [
    { character: ids[0], outcome: "正赛晋级", votes: 30 },
    { character: ids[1], outcome: "外卡赛", votes: 20 },
    { character: ids[2], outcome: "淘汰", votes: 10 },
  ];
  const source = [
    fence("match-table", { columns: ["outcome", "character", "works", "votes"], participants: rows }),
    fence("swiss-table", { columns: ["character", "works", "record", "pts"], participants: [
      { character: ids[0], wins: 3, losses: 0, pts: 3 },
    ] }),
  ].join("\n\n");
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { source, competitionCharacters: characters }));
  assert.doesNotMatch(html, />作品<\/th>/);
  assert.match(html, /角色1<\/a><span class="block truncate text-xs leading-tight text-muted-foreground">作品1<\/span>/);
  assert.match(html, /bg-\[#E7F2DE\] text-\[#376B4A\]">正赛晋级/);
  assert.match(html, /bg-\[#E3EDF8\] text-\[#3F6B94\]">外卡赛/);
  assert.match(html, /bg-\[#FBE4E3\] text-\[#A64545\]">淘汰/);
  assert.equal((html.match(/作品1<\/span>/g) ?? []).length, 2);
});

test("historical match presentation preserves a tie note without inventing weighted-vote qualifiers", () => {
  const data = resolveTournamentMatchPresentation({
    contestTitle: "历史比赛", status: "published", scheduledStartsAt: null, scheduledEndsAt: null,
    resultVisible: true, breakdownVisible: false, loveVoteWeight: null, tiebreakExplanation: "历史判定",
    left: null, right: null,
  });
  assert.equal(data.scoreQualifier, null);
  assert.equal(data.tiebreakExplanation, "历史判定");
});

test("preview identifies missing Character IDs and rejects avatar overrides", () => {
  const match = duel("match-1", ids[0], ids[1]);
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { source: fence("match", match), preview: true, competitionCharacters: {} }));
  assert.match(html, /角色资料不可用/);
  const invalid = { ...match, participants: [{ ...match.participants[0], avatar: "/image.webp" }, match.participants[1]] };
  assert.ok([...parseCompetitionMarkup(fence("match", invalid)).blocks.values()][0].error);
});

test("a screening table renders every entrant, including entrants past the old match preview limit", () => {
  const many = Array.from({ length: 120 }, (_, index) => {
    const id = "00000000-0000-4000-8000-" + String(1000 + index).padStart(12, "0");
    return { id, name: "Entrant " + index, imageUrl: `/avatars/${id}.webp`, works: [] };
  });
  const source = fence("match-table", {
    columns: ["rank", "character", "votes"],
    participants: many.map((character, index) => ({ character: character.id, rank: index + 1, votes: 120 - index })),
  });
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, {
    source, competitionCharacters: Object.fromEntries(many.map(character => [character.id, character])),
  }));
  assert.equal((html.match(/<tbody>[^]*?<\/tbody>/)?.[0].match(/<tr/g) ?? []).length, 120);
  assert.match(html, /Entrant 119/);
  const portraits = html.match(/<img\b[^>]*>/g) ?? [];
  assert.equal(portraits.length, 120);
  assert.ok(portraits.every(portrait => portrait.includes('loading="lazy"')));
  assert.match(html, /sticky top-0/);
  assert.match(html, /max-h-\[32rem\] overflow-auto/);
});
