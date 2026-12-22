import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HallOfFameGallery, type HallOfFameGalleryItem } from "../components/hall-of-fame-gallery";
import { formatChampionJourney } from "../lib/hall-of-fame-journey";
import {
  HALL_OF_FAME_IMAGE_TYPES,
  HALL_OF_FAME_MAX_FILE_SIZE,
  HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE,
  HALL_OF_FAME_THUMBNAIL_TYPES,
  hallOfFameIssues,
  resolveHallOfFamePoster,
} from "../lib/hall-of-fame";
import {
  hallOfFameEntryIdSchema,
  hallOfFameEntryInputSchema,
  hallOfFameJourneySchema,
  hallOfFameOrderSchema,
} from "../lib/validation/hall-of-fame";
import type { HallOfFameResultOption } from "../lib/types";

const entryId = "11111111-1111-4111-8111-111111111111";
const resultId = "22222222-2222-4222-8222-222222222222";
const characterId = "33333333-3333-4333-8333-333333333333";

const result: HallOfFameResultOption = {
  result_id: resultId,
  result_title: "夏季赛",
  status: "published",
  revision: 2,
  has_image: true,
  first_place_count: 1,
  shared_first: false,
  character_id: characterId,
  winner_name: "角色 Alpha",
  work_names: ["作品"],
  page_slug: "history",
  homepage_group_id: null,
  tournament_id: null,
};
const config = { hasManualPoster: false, reviewedCharacterId: characterId };
const input = { entryId: "", resultId, reviewedCharacterId: characterId, titleOverride: "", useResultPoster: "true" };

test("hall of fame input requires a result and accepts optional title and poster overrides", () => {
  assert.deepEqual(hallOfFameEntryInputSchema.parse({
    ...input, resultId: ` ${resultId} `, titleOverride: "  夏季赛  ", workName: "  作品  ",
  }), {
    entryId: null, resultId, reviewedCharacterId: characterId, titleOverride: "夏季赛", useResultPoster: true,
  });
  assert.equal(hallOfFameEntryInputSchema.parse(input).titleOverride, null);
  assert.equal(hallOfFameEntryInputSchema.parse({ ...input, reviewedCharacterId: "" }).reviewedCharacterId, null);
  assert.equal(hallOfFameEntryInputSchema.safeParse({ ...input, resultId: "" }).success, false);
  assert.equal(hallOfFameEntryIdSchema.safeParse("not-a-uuid").success, false);
  assert.equal(hallOfFameEntryInputSchema.safeParse({ ...input, titleOverride: "x".repeat(161) }).success, false);
  assert.equal("workName" in hallOfFameEntryInputSchema.parse({ ...input, workName: "x".repeat(201) }), false);
});

test("published unique champions with an effective poster can be displayed", () => {
  assert.deepEqual(hallOfFameIssues(result, config), []);
  assert.deepEqual(hallOfFameIssues({ ...result, has_image: false }, { ...config, hasManualPoster: true }), []);
  assert.deepEqual(hallOfFameIssues(result, { hasManualPoster: false, reviewedCharacterId: null }), []);
});

test("incomplete entries explain each reason that prevents public display", () => {
  assert.match(hallOfFameIssues(null, config).join(), /尚未关联/);
  assert.match(hallOfFameIssues({ ...result, status: "draft" }, config).join(), /未发布/);
  assert.match(hallOfFameIssues({ ...result, shared_first: true, first_place_count: 2 }, config).join(), /并列第一/);
  assert.match(hallOfFameIssues({ ...result, first_place_count: 0 }, config).join(), /尚未确定冠军/);
  assert.match(hallOfFameIssues({ ...result, character_id: null }, config).join(), /缺少角色关联/);
  assert.match(hallOfFameIssues({ ...result, has_image: false }, config).join(), /缺少海报/);
  assert.match(hallOfFameIssues(result, { ...config, hasManualPoster: true, reviewedCharacterId: entryId }).join(), /重新|核实/);
  assert.equal(hallOfFameIssues({ ...result, status: "draft", has_image: false }, config).length, 2);
});

test("a result image is reused when a manually uploaded poster is absent", () => {
  const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
    const manual = resolveHallOfFamePoster("entries/poster.jpg", "entries/thumb.jpg", result);
    assert.equal(manual?.source, "manual");
    assert.match(manual?.posterUrl ?? "", /hall-of-fame-posters\/entries\/poster\.jpg$/);
    const fallback = resolveHallOfFamePoster(null, null, result);
    assert.deepEqual(fallback, { source: "result", posterUrl: `/api/results/${resultId}/image?v=2`, thumbnailUrl: `/api/results/${resultId}/image?v=2` });
    assert.equal(resolveHallOfFamePoster(null, null, { ...result, has_image: false }), null);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
  }
});

test("hall of fame ordering rejects duplicate ids", () => {
  assert.equal(hallOfFameOrderSchema.safeParse([entryId, entryId]).success, false);
  assert.equal(hallOfFameOrderSchema.safeParse([entryId, resultId]).success, true);
});

test("historical journeys accept ordered single-line matches and reject incomplete rows", () => {
  const journey = [{ stage: " 海选 ", opponentCharacterId: null, score: "30 分 · 1st/50" }, { stage: "决赛", opponentCharacterId: characterId, score: "64 : 32" }];
  assert.deepEqual(hallOfFameJourneySchema.parse(journey), [{ ...journey[0], stage: "海选" }, journey[1]]);
  assert.equal(hallOfFameJourneySchema.safeParse([{ ...journey[1], score: "" }]).success, false);
  assert.equal(hallOfFameJourneySchema.safeParse([{ ...journey[1], opponentCharacterId: "对手" }]).success, false);
  assert.match(hallOfFameIssues(result, { reviewedCharacterId: null, hasManualPoster: false, hasCuratedContent: true }).join(), /核实/);
});

test("champion journeys use champion-first duel scores and the complete field size for group stages", () => {
  const candidate = { id: entryId, name: "Champion", score: 28, rank: 3 };
  assert.deepEqual(formatChampionJourney([
    { title: "Fixture screening", stage: { kind: "screening", metadata: {} }, candidates: [candidate], opponent: null, participantCount: 55 },
    { title: "Fixture final", stage: { kind: "knockout", metadata: { round: "final" } }, candidates: [{ ...candidate, score: 80, rank: 1 }], opponent: { name: "Opponent", score: 60, characterId }, participantCount: 2 },
  ]), [
    { stage: "海选赛", opponent: "", opponentCharacterId: null, score: "28 分 · 3rd/55" },
    { stage: "冠军赛", opponent: "Opponent", opponentCharacterId: characterId, score: "80 : 60" },
  ]);
});

test("only the active champion card displays commentary, original name and journey details", () => {
  const champion: HallOfFameGalleryItem = {
    id: entryId, resultId, resultRevision: 1, characterId, eventTitle: "Fixture tournament", winnerName: "Champion", nameOriginal: "チャンピオン",
    workNames: ["Fixture work"], championCommentary: "Curated victory story",
    historicalJourney: [{ stage: "Final", opponent: "Opponent", opponentCharacterId: resultId, score: "66 : 32" }], isSystemTournament: false,
    posterUrl: "/poster.jpg", thumbnailUrl: "/thumb.jpg", journeyHref: "/pages/fixture",
  };
  const other = { ...champion, id: resultId, winnerName: "Other", nameOriginal: "その他", championCommentary: "Other commentary", journeyHref: "/pages/other" };
  const html = renderToStaticMarkup(createElement(HallOfFameGallery, { items: [champion, other] }));
  assert.match(html, /data-active="true"/);
  assert.match(html, /data-active="false"/);
  assert.match(html, /チャンピオン/);
  assert.match(html, /lang="ja">チャンピオン<\/p>/);
  assert.match(html, /Fixture work/);
  assert.match(html, /Curated victory story/);
  assert.match(html, /Opponent/);
  assert.match(html, new RegExp(`href="/characters/${resultId}"[^>]*>Opponent</a>`));
  assert.match(html, /66 : 32/);
  assert.match(html, /href="\/pages\/fixture"[^>]*>查看完整赛事<\/a>/);
  assert.doesNotMatch(html, /Other commentary|その他|href="\/pages\/other"/);
  const equalNames = renderToStaticMarkup(createElement(HallOfFameGallery, {
    items: [{ ...champion, winnerName: "綾地寧々", nameOriginal: "綾地寧々" }],
  }));
  assert.match(equalNames, /lang="ja">綾地寧々<\/p>/);
});

test("hall of fame keeps originals while constraining thumbnails", () => {
  assert.equal(HALL_OF_FAME_IMAGE_TYPES.includes("image/png"), true);
  assert.equal(HALL_OF_FAME_THUMBNAIL_TYPES.includes("image/png" as never), false);
  assert.equal(HALL_OF_FAME_MAX_FILE_SIZE, 20 * 1024 * 1024);
  assert.equal(HALL_OF_FAME_THUMBNAIL_MAX_FILE_SIZE, 320 * 1024);
});
