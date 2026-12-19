import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GroupContestControl } from "../components/group-contest-control";
import { formatRelativeContestTime } from "../components/relative-contest-time";
import { formatContestOrdinal } from "../lib/contest-rank-styles";
import {
  GROUP_HOMEPAGE_RECENT_RESULT_LIMIT,
  groupContestMatchesQuery,
  partitionGroupHomepageContests,
  resolveGroupHomepageResultAvailability,
  type GroupHomepageContest,
} from "../lib/group-homepage";

function contest(
  title: string,
  status: GroupHomepageContest["status"],
  overrides: Partial<GroupHomepageContest> = {},
): GroupHomepageContest {
  return {
    id: `${title}-${status}`,
    voteHref: "/groups/group/vote",
    title,
    description: null,
    imageUrl: null,
    status,
    voteType: "single",
    votingStartsAt: null,
    votingEndsAt: null,
    updatedAt: "2026-07-01T00:00:00Z",
    resultVisible: false,
    breakdownVisible: false,
    loveVoteWeight: null,
    participants: [],
    searchText: title.normalize("NFKC").toLocaleLowerCase("zh-CN"),
    ...overrides,
  };
}

test("group result cards link only associated characters, independently of the match trigger", () => {
  const participant = { id: "candidate", name: "Linked character", characterId: "character-id",
    imageUrl: null, score: 5, normalScore: 5, loveScore: 0, loveVoteCount: 0, isWinner: true };
  const participants = [participant, { ...participant, id: "other", name: "Unlinked option", characterId: null }];
  const render = (resultVisible: boolean) => renderToStaticMarkup(createElement(GroupContestControl, {
    contest: contest("Fixture match", "published", { resultVisible, participants }), referenceNow: 0,
  }));
  const html = render(true);
  assert.match(html, /<a[^>]*href="\/characters\/character-id"[^>]*>Linked character<\/a>/);
  assert.doesNotMatch(html, /<button[^>]*>[\s\S]*?<a[^>]*>[\s\S]*?<\/button>/);
  assert.doesNotMatch(html, /<a[^>]*>Unlinked option<\/a>/);
  assert.doesNotMatch(render(false), /href="\/characters\//);
});

test("group homepage partitions statuses and uses natural Chinese title order", () => {
  const result = partitionGroupHomepageContests([
    contest("比赛 10", "voting"),
    contest("比赛 2", "nominating"),
    contest("后台提名", "admin_nominating"),
    contest("比赛 3", "waiting"),
    contest("草稿", "draft"),
  ]);
  assert.deepEqual(result.ongoing.map((item) => item.title), ["比赛 2", "比赛 10"]);
  assert.deepEqual(result.upcoming.map((item) => item.title), ["比赛 3"]);
  assert.equal(result.recent.length, 0);
});

test("recent contests prefer scheduled end time and fall back to updated time", () => {
  const result = partitionGroupHomepageContests([
    contest("Older", "published", {
      votingEndsAt: "2026-07-02T00:00:00Z",
      updatedAt: "2026-07-10T00:00:00Z",
    }),
    contest("Fallback", "closed", { updatedAt: "2026-07-04T00:00:00Z" }),
    contest("Newest", "published", {
      votingEndsAt: "2026-07-05T00:00:00Z",
    }),
  ]);
  assert.deepEqual(result.recent.map((item) => item.title), [
    "Newest",
    "Fallback",
    "Older",
  ]);
});

test("group homepage result failures and incomplete tallies fail closed", () => {
  assert.deepEqual(
    resolveGroupHomepageResultAvailability({
      status: "published",
      fullResultsVisible: true,
      showWeightedLoveScore: true,
      resultDataAvailable: false,
      tallyComplete: true,
    }),
    { scoresVisible: false, breakdownVisible: false },
  );
  assert.deepEqual(
    resolveGroupHomepageResultAvailability({
      status: "published",
      fullResultsVisible: true,
      showWeightedLoveScore: true,
      resultDataAvailable: true,
      tallyComplete: false,
    }),
    { scoresVisible: false, breakdownVisible: false },
  );
});

test("group homepage publishes complete tallies and caps recent results", () => {
  assert.equal(GROUP_HOMEPAGE_RECENT_RESULT_LIMIT, 20);
  assert.deepEqual(
    resolveGroupHomepageResultAvailability({
      status: "published",
      fullResultsVisible: true,
      showWeightedLoveScore: true,
      resultDataAvailable: true,
      tallyComplete: true,
    }),
    { scoresVisible: true, breakdownVisible: true },
  );
});

test("recent result search matches normalized hidden carousel candidate names", () => {
  const value = contest("Final", "published", {
    searchText: "final mock contestant 02 测试选手",
  });
  assert.equal(groupContestMatchesQuery(value, "ＭＯＣＫ contestant 02"), true);
  assert.equal(groupContestMatchesQuery(value, "测试选手"), true);
  assert.equal(groupContestMatchesQuery(value, "not present"), false);
});

test("contest relative time formats past and future units", () => {
  const now = Date.parse("2026-07-17T00:00:00Z");
  assert.equal(
    formatRelativeContestTime("2026-07-19T00:00:00Z", now, "starts"),
    "2天后开始",
  );
  assert.equal(
    formatRelativeContestTime("2026-07-17T02:00:00Z", now, "ends"),
    "2小时后结束",
  );
  assert.equal(
    formatRelativeContestTime("2026-07-16T22:00:00Z", now, "ended"),
    "2小时前结束",
  );
  assert.equal(
    formatRelativeContestTime("2026-07-16T23:59:30Z", now, "ended"),
    "刚刚结束",
  );
});

test("contest ranks use English ordinal suffixes", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 11, 12, 13, 21].map(formatContestOrdinal),
    ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st"],
  );
});
