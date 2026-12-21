import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer } from "../components/markdown-renderer";
import { ResultStandings } from "../components/result-standings";
import { TournamentHistoryCard } from "../components/tournament-history-card";
import { historyOverviewSchema } from "../lib/history-overview";
import type { ResultDetail } from "../lib/competition-results";
import { extractResultReferences } from "../lib/markdown-result-references";
import { groupResultPlacements, resultDisplayGroupsSchema } from "../lib/result-display-groups";

const id = "4d288839-d7dd-465b-a4cb-df5668785605";
const characterId = "6c2f946f-c11f-5525-a134-1311a27ffca2";
const groups = [{ from: 1, to: 2, label: "Finalists" }, { from: 4, to: null, label: "Later" }];
const placements: ResultDetail["placements"] = [
  { id: "first", rank_from: 1, rank_to: 1, name: "Champion" },
  { id: "tie-a", rank_from: 2, rank_to: 3, name: "Tied A" },
  { id: "tie-b", rank_from: 2, rank_to: 3, name: "Tied B" },
  { id: "last", rank_from: 4, rank_to: 4, name: "Fourth" },
].map(row => ({
  ...row, character_id: characterId, tournament_entry_id: null, finish_stage: null,
  display_name: null, character_name: row.name, avatar_path: null, work_names: ["Work of " + row.name],
}));

const result: ResultDetail = {
  id, title: "Fixture Result", event_date: null, tournament_id: null,
  status: "published", published_at: "2026-01-01", revision: 1, rule_version: null,
  has_image: false, page: null, homepage_group_id: null, display_groups: groups, placements,
};

test("display groups preserve tab order, keep a tie together, and retain uncovered placements", () => {
  const configured = [{ from: 4, to: null, label: "Later" }, { from: 2, to: 2, label: "Tied" }];
  assert.equal(resultDisplayGroupsSchema.safeParse(configured).success, true);
  assert.deepEqual(groupResultPlacements(placements, configured).map(tab => [tab.label, tab.placements.map(row => row.id)]),
    [["Later", ["last"]], ["Tied", ["tie-a", "tie-b"]], ["其他", ["first"]]]);
  assert.equal(resultDisplayGroupsSchema.safeParse([{ from: 1, to: null, label: "A" }, groups[1]]).success, false);
  assert.equal(resultDisplayGroupsSchema.safeParse([{ from: 3, to: 2, label: "A" }]).success, false);
  assert.equal(resultDisplayGroupsSchema.safeParse([{ from: 0, to: 1, label: "A" }]).success, false);
});

test("the shared standings keeps all rows when grouping is disabled", () => {
  const html = renderToStaticMarkup(createElement(ResultStandings, { result: { ...result, display_groups: [] } }));
  assert.doesNotMatch(html, /role="tab"/);
  assert.match(html, /Champion/);
  assert.match(html, /Tied A/);
  assert.match(html, /Fourth/);
  assert.match(html, new RegExp("/characters/" + characterId));
});

test("compact standings show character then the ordinal rank, and omit repeated titles and finish stages", () => {
  const data = { ...result, placements: placements.map(row => ({ ...row, finish_stage: "Historic stage" })) };
  const html = renderToStaticMarkup(createElement(ResultStandings, { result: data }));
  assert.match(html, /aria-orientation="horizontal"[^>]*class="[^"]*overflow-x-auto[^"]*border-b/);
  assert.match(html, /max-h-96[^"]*flex-col/);
  assert.match(html, /role="tabpanel"[^>]*class="[^"]*overflow-y-auto/);
  assert.match(html, /Champion<\/a>[\s\S]*?Work of Champion/);
  assert.match(html, /2nd – 3rd<\/span>/);
  assert.match(html, /bg-\[#D4A72C\][^"]*">1st<\/span>/);
  assert.doesNotMatch(html, /Fixture Result|Historic stage|止步阶段/);
});

test("final standings share the character profile ordinal palette and retain plain later ranks", () => {
  const ranks = [1, 2, 3, 4, 5, 11, 21];
  const rows = ranks.map(rank => ({ ...placements[0], id: "rank-" + rank, rank_from: rank, rank_to: rank }));
  const html = renderToStaticMarkup(createElement(ResultStandings, { result: { ...result, display_groups: [], placements: rows } }));
  assert.match(html, /bg-\[#D4A72C\][^"]*">1st<\/span>/);
  assert.match(html, /bg-\[#B8BDC4\][^"]*">2nd<\/span>/);
  assert.match(html, /bg-\[#B8733F\][^"]*">3rd<\/span>/);
  assert.match(html, /bg-\[#BFDDBF\][^"]*">4th<\/span>/);
  assert.match(html, /class="[^"]*text-primary[^"]*">5th<\/span>/);
  assert.match(html, />11th<\/span>/);
  assert.match(html, />21st<\/span>/);
});

test("standings render a desktop-only poster beside an independent ranking container", () => {
  for (const display_groups of [groups, []]) {
    const html = renderToStaticMarkup(createElement(ResultStandings, {
      result: { ...result, display_groups, has_image: true },
    }));
    assert.match(html, /<img[^>]*alt="Fixture Result海报"[^>]*class="hidden[^\"]*lg:block/);
    assert.match(html, new RegExp(`/api/results/${id}/image\\?v=1`));
    assert.match(html, /<img[^>]*><div class="flex max-h-96 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card/);
    assert.ok(html.indexOf("Fixture Result海报") < html.indexOf(display_groups.length ? 'role="tablist"' : '<table'));
  }
  const html = renderToStaticMarkup(createElement(ResultStandings, { result }));
  assert.doesNotMatch(html, /\/image\?v=1/);
});

test("the history overview shows the existing poster, date, top placements and public result destination", () => {
  const later = { ...placements[0], id: "later", rank_from: 5, rank_to: 5, name: "Fifth place" };
  const summary = { ...result, has_image: true, event_date: "2026-06-05", placements: [...placements, later],
    page: { id, title: "History", slug: "fixture-results", visibility: "public" as const } };
  const html = renderToStaticMarkup(createElement(TournamentHistoryCard, { result: summary }));
  assert.match(html, /Fixture Result海报/);
  assert.match(html, /datetime="2026-06-05"/i);
  assert.match(html, /href="\/pages\/fixture-results"[^>]*>Fixture Result<\/a>/);
  assert.match(html, /Champion/);
  assert.match(html, /2nd – 3rd/);
  assert.match(html, /4th/);
  assert.match(html, /aria-label="冠军"[\s\S]*?sm:text-3xl[^>]*>Champion<\/a>/);
  assert.match(html, /aria-label="第二至第四名"[^>]*class="[^"]*grid-cols-3/);
  for (const name of ["Tied A", "Tied B", "Fourth"]) {
    assert.match(html, new RegExp(`class="truncate text-\\[11px\\] text-muted-foreground sm:text-xs" title="Work of ${name}">Work of ${name}</p>`));
  }
  assert.doesNotMatch(html, /Fifth place|role="tab"|查看完整赛事结果/);
  const noDestination = renderToStaticMarkup(createElement(TournamentHistoryCard, { result }));
  assert.doesNotMatch(noDestination, /查看完整赛事结果|\/api\/results\//);
});

test("the overview selection accepts an explicit empty list and rejects duplicate or invalid result IDs", () => {
  assert.deepEqual(historyOverviewSchema.parse({ resultIds: [] }), { resultIds: [] });
  assert.deepEqual(historyOverviewSchema.parse({ resultIds: [id, characterId] }), { resultIds: [id, characterId] });
  assert.equal(historyOverviewSchema.safeParse({ resultIds: [id, id.toUpperCase()] }).success, false);
  assert.equal(historyOverviewSchema.safeParse({ resultIds: ["invalid"] }).success, false);
});

test("Markdown result embeds use validated IDs, deduplicate references and keep code examples literal", () => {
  const reference = "```result\n" + id + "\n```";
  const codeExample = "````markdown\n" + reference + "\n````";
  const source = [reference, reference, codeExample, "```result\ninvalid-uuid\n```"].join("\n\n");
  assert.deepEqual(extractResultReferences(source), [id]);
  assert.deepEqual(extractResultReferences(codeExample), []);
  const output = renderToStaticMarkup(createElement(MarkdownRenderer, { source, results: { [id]: result } }));
  assert.equal((output.match(/role="tablist"/g) ?? []).length, 2);
  assert.doesNotMatch(output, /Fixture Result/);
  assert.match(output, /Champion/);
  assert.match(output, /Finalists/);
  assert.doesNotMatch(output, /invalid-uuid/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(MarkdownRenderer, { source: reference, results: { [id]: null } })),
    /Fixture Result|role="tablist"/);
  assert.match(renderToStaticMarkup(createElement(MarkdownRenderer, { source: reference, preview: true })),
    /最终排名暂未公开或不可用/);
});
