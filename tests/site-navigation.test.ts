import assert from "node:assert/strict";
import test from "node:test";
import { navigationLayoutSchema, siteNavigationFormSchema, siteNavigationSettingsSchema } from "../lib/validation/site-navigation";
import { DEFAULT_NAVIGATION_LAYOUT, HISTORY_FIXED_LINKS, resolveHistoryLinks } from "../lib/navigation-layout";
import {
  buildActivityBreadcrumbs,
  getPageSection,
  getActiveSection,
  getResultsHref,
  getResultsMembership,
  updateNavigationTargets,
  type SiteNavigationData,
} from "../lib/page-navigation";

const groupId = "11111111-1111-4111-8111-111111111111";
const contestId = "22222222-2222-4222-8222-222222222222";

test("existing navigation settings preserve their results group when the nomination target is absent", () => {
  assert.deepEqual(siteNavigationSettingsSchema.parse({ resultsGroupId: groupId }), {
    resultsGroupId: groupId,
    nominationContestId: null,
  });
});

test("navigation settings preserve independent voting and nomination destinations including disabled entries", () => {
  for (const value of [
    { resultsGroupId: groupId, nominationContestId: contestId },
    { resultsGroupId: null, nominationContestId: contestId },
    { resultsGroupId: groupId, nominationContestId: null },
    { resultsGroupId: null, nominationContestId: null },
  ]) assert.deepEqual(siteNavigationSettingsSchema.parse(value), value);
});

test("navigation form requires explicit valid targets or the disabled option", () => {
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: groupId, nominationContestId: contestId }).success, true);
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: "none", nominationContestId: "none" }).success, true);
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: groupId, nominationContestId: "https://example.com" }).success, false);
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: "broken", nominationContestId: contestId }).success, false);
});

test("results destinations accept one group or independent contest, never both", () => {
  assert.equal(siteNavigationSettingsSchema.safeParse({ resultsGroupId: null, resultsContestId: contestId }).success, true);
  assert.equal(siteNavigationSettingsSchema.safeParse({ resultsGroupId: groupId, resultsContestId: contestId }).success, false);
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: "none", resultsContestId: contestId, nominationContestId: "none" }).success, true);
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: groupId, resultsContestId: contestId, nominationContestId: "none" }).success, false);
});

test("changing or disabling the default entry updates results membership independently of history", () => {
  const previous = { resultsGroupId: groupId, nominationContestId: null };
  const next = updateNavigationTargets(previous, {
    resultsGroupId: null,
    resultsContestId: contestId,
    nominationContestId: null,
  });
  assert.equal(getResultsHref(next), `/contests/${contestId}`);
  assert.deepEqual(getResultsMembership(next), { resultsGroupIds: [], resultsContestIds: [contestId] });
  const disabled = updateNavigationTargets(next, {
    resultsGroupId: null,
    resultsContestId: null,
    nominationContestId: null,
  });
  assert.equal(getResultsHref(disabled), null);
  assert.deepEqual(getResultsMembership(disabled), { resultsGroupIds: [], resultsContestIds: [] });
  assert.deepEqual(siteNavigationSettingsSchema.parse(disabled), disabled);
  assert.deepEqual(previous, { resultsGroupId: groupId, nominationContestId: null });
});

test("results-only updates preserve the homepage nomination target", () => {
  const previous = { resultsGroupId: groupId, nominationContestId: contestId };
  assert.equal(siteNavigationFormSchema.safeParse({ resultsGroupId: "none", resultsContestId: contestId }).success, true);
  assert.equal(updateNavigationTargets(previous, { resultsGroupId: null, resultsContestId: contestId }).nominationContestId, contestId);
});

const group = { id: groupId, name: "5th 工萌 · 人外杯" };
const contest = { id: contestId, title: "半决赛第一场", group_id: groupId };
const settings = { resultsGroupId: groupId, nominationContestId: null };
const navigation: SiteNavigationData = {
  items: ["home", "results", "history", "characters"],
  resultsHref: `/groups/${groupId}`,
  resultsGroupIds: [groupId],
  resultsContestIds: [contestId],
  historyGroupIds: [],
  historyContestIds: [],
  historyLinks: [],
};

test("all group and contest descendants retain their assigned top-level section", () => {
  for (const suffix of ["", "/", "/vote", "/nominate", "/results", "/my-nominations"]) {
    assert.equal(getPageSection(`/groups/${groupId}${suffix}`, navigation), "results");
    assert.equal(getPageSection(`/contests/${contestId}${suffix}`, navigation), "results");
  }
  assert.equal(getPageSection(`/contests/${contestId}/results?view=bracket#round-2`, navigation), "results");
  assert.equal(getPageSection(`/groups/${groupId}-other/vote`, navigation), "home");
  assert.equal(getPageSection("/contests/unassigned/nominate", navigation), "home");
  assert.equal(getPageSection("/groups/unassigned", navigation), "home");
});

test("the overview and hall of fame share the history section; admin and account pages do not select a public section", () => {
  assert.equal(getPageSection("/", navigation), "home");
  assert.equal(getPageSection("/history", navigation), "history");
  assert.equal(getPageSection("/hall-of-fame", navigation), "history");
  assert.equal(getPageSection("/hall-of-fame/champions", navigation), "history");
  for (const path of ["/admin", "/admin/hall-of-fame", "/me/nominations", "/login", "/hall-of-fame-other"]) {
    assert.equal(getPageSection(path, navigation), null);
  }
});

test("character lookup and profiles use the character navigation section", () => {
  assert.equal(getPageSection("/characters?work=Example&page=2", navigation), "characters");
  assert.equal(getPageSection(`/characters/${contestId}/`, navigation), "characters");
  assert.equal(getPageSection("/admin/characters", navigation), null);
  assert.equal(getPageSection("/characters-other", navigation), null);
});

test("results breadcrumbs start at their section and contain clickable resource parents", () => {
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership(settings), { group }), [
    { label: "赛程结果" },
    { label: group.name },
  ]);
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership(settings), { group, contest, current: "投票结果" }), [
    { label: "赛程结果" },
    { label: group.name, href: `/groups/${groupId}` },
    { label: contest.title, href: `/contests/${contestId}` },
    { label: "投票结果" },
  ]);
  for (const current of ["本轮投票", "参与提名", "赛程结果", "我的提名"]) {
    const items = buildActivityBreadcrumbs(getResultsMembership(settings), { group, contest, current });
    assert.equal(items[0].label, "赛程结果");
    assert.deepEqual(items.at(-1), { label: current });
  }
});

test("unassigned activities stay under home and retain their real group hierarchy", () => {
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership({ resultsGroupId: null, nominationContestId: null }), {
    group,
    contest,
    current: "参与提名",
  }), [
    { label: "活动首页", href: "/" },
    { label: group.name, href: `/groups/${groupId}` },
    { label: contest.title, href: `/contests/${contestId}` },
    { label: "参与提名" },
  ]);
});

test("an individually assigned contest does not invent a results parent for its unassigned group", () => {
  const directSettings = { resultsGroupId: null, resultsContestId: contestId, nominationContestId: null };
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership(directSettings), { group, contest, current: "投票结果" }), [
    { label: "赛程结果" },
    { label: contest.title, href: `/contests/${contestId}` },
    { label: "投票结果" },
  ]);
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership(directSettings), { contest: { ...contest, group_id: null } }), [
    { label: "赛程结果" },
    { label: contest.title },
  ]);
});

test("missing optional group metadata does not misclassify a contest with a known group relationship", () => {
  assert.deepEqual(buildActivityBreadcrumbs(getResultsMembership(settings), { contest, group: null, current: "我的提名" }), [
    { label: "赛程结果" },
    { label: contest.title, href: `/contests/${contestId}` },
    { label: "我的提名" },
  ]);
});

test("history targets have their own membership, with results priority for shared destinations", () => {
  const history = { ...navigation, historyGroupIds: [groupId, "old-group"], historyContestIds: [contestId, "old-contest"], historyLinks: [{ targetType: "page" as const, targetId: groupId, label: "S1", href: "/pages/s1" }] };
  assert.equal(getPageSection(`/groups/${groupId}`, history), "results");
  assert.equal(getPageSection(`/contests/${contestId}/results`, history), "results");
  assert.equal(getPageSection("/groups/old-group/vote", history), "history");
  assert.equal(getPageSection("/contests/old-contest/results", history), "history");
  assert.equal(getPageSection("/pages/s1", history), "history");
  assert.equal(getPageSection("/pages/s1-other", history), null);
  assert.deepEqual(buildActivityBreadcrumbs(history, { group: { id: "old-group", name: "S4" } })[0], { label: "赛事历史", href: "/history" });
});

test("legacy layouts retain their order and targets while merging the old history and hall of fame visibility", () => {
  const historyItems = [{ targetType: "page", targetId: groupId, label: "S1" }];
  const legacy = { version: 1, historyItems, items: [
    { section: "hall-of-fame", visible: true }, { section: "characters", visible: false },
    { section: "history", visible: false }, { section: "home", visible: true }, { section: "results", visible: true },
  ] };
  const normalized = navigationLayoutSchema.parse(legacy);
  assert.deepEqual(normalized, { version: 2, historyItems, items: [
    { section: "characters", visible: false }, { section: "history", visible: true },
    { section: "home", visible: true }, { section: "results", visible: true },
  ] });
  legacy.items[0].visible = false;
  assert.equal(navigationLayoutSchema.parse(legacy).items[1].visible, false);
  assert.deepEqual(HISTORY_FIXED_LINKS.map(link => link.href), ["/hall-of-fame", "/history"]);
});

test("layout permits reordered hidden fixed items and rejects duplicate sections or history targets", () => {
  const layout = { ...DEFAULT_NAVIGATION_LAYOUT, items: [...DEFAULT_NAVIGATION_LAYOUT.items].reverse().map(item => ({ ...item, visible: item.section !== "home" })) };
  assert.deepEqual(navigationLayoutSchema.parse(layout), layout);
  assert.equal(navigationLayoutSchema.safeParse({ ...layout, items: [...layout.items.slice(1), layout.items[1]] }).success, false);
  const target = { targetType: "page", targetId: groupId, label: null };
  assert.equal(navigationLayoutSchema.safeParse({ ...layout, historyItems: [target, target] }).success, false);
});

test("history links resolve current titles and slugs by ID and omit unavailable destinations", () => {
  const items = [{ targetType: "page" as const, targetId: groupId, label: null }, { targetType: "group" as const, targetId: contestId, label: "Custom" }, { targetType: "page" as const, targetId: contestId, label: "Private" }];
  const destinations = new Map([[`page:${groupId}`, { href: "/pages/renamed", label: "Renamed" }], [`group:${contestId}`, { href: `/groups/${contestId}`, label: "Group" }]]);
  assert.deepEqual(resolveHistoryLinks(items, destinations).map(({ href, label }) => ({ href, label })), [{ href: "/pages/renamed", label: "Renamed" }, { href: `/groups/${contestId}`, label: "Custom" }]);
});

test("current page metadata overrides an older layout snapshot without leaking to the next route", () => {
  const path = "/contests/newly-assigned/nominate";
  const currentPage = { pathname: path, section: "results" as const };
  assert.equal(getPageSection(path, navigation), "home");
  assert.equal(getActiveSection(path, navigation, currentPage), "results");
  assert.equal(getActiveSection("/contests/unassigned", navigation, currentPage), "home");
  assert.equal(getActiveSection("/hall-of-fame", navigation, currentPage), "history");
  assert.equal(getActiveSection("/admin", navigation, currentPage), null);
  assert.equal(getActiveSection(path, navigation, null), "home");
});
