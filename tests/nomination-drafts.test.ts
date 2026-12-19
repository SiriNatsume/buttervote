import assert from "node:assert/strict";
import test from "node:test";
import {
  createNominationDraft,
  getNominationDraftError,
  nominationDraftImagePath,
  nominationDraftStorageKey,
  restoreNominationDrafts,
  serializeNominationDrafts,
  type SavedNominationDrafts,
} from "../lib/nomination-drafts";
import { getNominationSourceError, mergeNominationSourceIds, nominationCharacterFields, parseNominationCharacter } from "../lib/validation/nomination-character";

const userId = "3012ecbd-b471-4b2a-a277-df4a9e6cd2d9";
const contestId = "29558f7d-7482-46f0-b96c-e9de822e853a";

function snapshot(): SavedNominationDrafts {
  const draft = createNominationDraft();
  return {
    version: 1, userId, contestId, nominatorDisplayName: "提名者",
    drafts: [{ ...draft, name: "候选 A", description: "简介", image: {
      imagePath: nominationDraftImagePath(userId, draft.id),
      imageWidth: 768, imageHeight: 768, imageSize: 80000, imageVersion: 1792159200000,
    } }],
  };
}

test("draft recovery preserves candidate IDs, text, shared name and uploaded image metadata", () => {
  const saved = snapshot();
  assert.deepEqual(restoreNominationDrafts(serializeNominationDrafts(saved), userId, contestId), saved);
});

test("draft recovery preserves submitted source keys, works, and the existing-role image fallback", () => {
  const saved = snapshot();
  saved.drafts[0].character = {
    kind: "new",
    name_original: "原作名",
    works: [{ name: "作品" }],
    refs: [{ provider: "vndb", external_id: "c42" }],
  };
  const existing = createNominationDraft();
  existing.name = "自定义候选项";
  existing.character = { kind: "existing", id: contestId, name: "本站角色", avatarPath: "characters/example/image.jpg" };
  saved.drafts.push(existing);

  assert.deepEqual(restoreNominationDrafts(serializeNominationDrafts(saved), userId, contestId), saved);
  assert.equal(getNominationDraftError(existing, true), null);
  assert.match(getNominationDraftError({ ...existing, character: null }, true) ?? "", /要求图片/);
});

test("drafts are isolated by user and contest, including when a value is stored under the wrong key", () => {
  const raw = serializeNominationDrafts(snapshot());
  assert.equal(restoreNominationDrafts(raw, "another-user", contestId), null);
  assert.equal(restoreNominationDrafts(raw, userId, "another-contest"), null);
  assert.notEqual(nominationDraftStorageKey(userId, contestId), nominationDraftStorageKey("another-user", contestId));
  assert.notEqual(nominationDraftStorageKey(userId, contestId), nominationDraftStorageKey(userId, "another-contest"));
});

test("malformed, incompatible and absent saved drafts fall back without throwing", () => {
  for (const raw of [null, "", "{broken", "null", "[]", '{"version":2}', '{"version":1,"drafts":{}}']) {
    assert.equal(restoreNominationDrafts(raw, userId, contestId), null);
  }
});

test("recovery drops confirmed submissions and duplicate IDs while preserving unsent candidates", () => {
  const saved = snapshot();
  const unsent = { ...createNominationDraft(), name: "候选 B" };
  saved.drafts.push(saved.drafts[0], unsent, unsent);
  const restored = restoreNominationDrafts(JSON.stringify(saved), userId, contestId, new Set([saved.drafts[0].id]));
  assert.deepEqual(restored?.drafts, [unsent]);
});

test("recovery never attaches an image from another account or candidate", () => {
  const saved = snapshot();
  saved.drafts[0].image!.imagePath = nominationDraftImagePath("another-user", saved.drafts[0].id);
  const restored = restoreNominationDrafts(JSON.stringify(saved), userId, contestId);
  assert.equal(restored?.drafts[0].image, null);
  assert.equal(restored?.drafts[0].name, "候选 A");
});

test("empty cards are omitted from storage but text-only and image-only drafts are retained", () => {
  const saved = snapshot();
  const imageOnly = { ...saved.drafts[0], name: "", description: "" };
  const textOnly = { ...createNominationDraft(), description: "稍后填名字" };
  saved.drafts = [createNominationDraft(), imageOnly, textOnly];
  const restored = restoreNominationDrafts(serializeNominationDrafts(saved), userId, contestId);
  assert.deepEqual(restored?.drafts, [imageOnly, textOnly]);
});

test("per-candidate validation respects required images, optional images and description limits", () => {
  const draft: ReturnType<typeof createNominationDraft> = {
    ...createNominationDraft(), name: "候选", description: "测试简介",
    character: { kind: "new", works: [], refs: [{ provider: "vndb", external_id: "c42" }] },
  };
  assert.equal(getNominationDraftError(draft, false, 4), null);
  assert.match(getNominationDraftError(draft, true, 4)!, /图片/);
  assert.match(getNominationDraftError(draft, false, 3)!, /最多 3 字/);
  assert.match(getNominationDraftError({ ...draft, name: "  " }, false)!, /名称/);
  assert.match(getNominationDraftError({ ...draft, name: "名".repeat(121) }, false)!, /120/);
  assert.equal(getNominationDraftError({ ...draft, description: "😀😀" }, false, 2), null);
});

test("new nominations need one source while existing selections and unfinished drafts can be restored", () => {
  const saved = snapshot();
  saved.drafts[0].character = { kind: "new", works: [], refs: [], source_inputs: { vndb: "https://vndb.org/" } };
  assert.deepEqual(restoreNominationDrafts(serializeNominationDrafts(saved), userId, contestId), saved);
  assert.match(getNominationDraftError(saved.drafts[0], false) ?? "", /VNDB/);
  assert.match(getNominationSourceError(null) ?? "", /至少/);
  assert.equal(getNominationSourceError({ kind: "existing", id: contestId, name: "已建档", avatarPath: null }), null);
});

test("editable source links are normalized, replace the prior refs and are stored as IDs", () => {
  const result = parseNominationCharacter(JSON.stringify({
    kind: "new", refs: [{ provider: "vndb", external_id: "c9" }], works: [],
    source_inputs: { bangumi: "12\nhttps://bgm.tv/character/12", anilist: "https://anilist.co/character/27/test", vndb: "https://vndb.org/c51" },
  }));
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(getNominationSourceError(result.data), null);
  assert.deepEqual(nominationCharacterFields(result.data).proposed_character?.refs, [
    { provider: "bangumi", external_id: "12" },
    { provider: "anilist", external_id: "27" },
    { provider: "vndb", external_id: "c51" },
  ]);

  const cleared = parseNominationCharacter(JSON.stringify({
    kind: "new", works: [], refs: [{ provider: "vndb", external_id: "c51" }], source_inputs: { vndb: "" },
  }));
  assert.equal(cleared.success, true);
  if (cleared.success) assert.match(getNominationSourceError(cleared.data) ?? "", /至少/);
});

test("work links, foreign hosts and multiple VNDB role IDs are rejected", () => {
  for (const source_inputs of [
    { vndb: "https://vndb.org/v51" }, { vndb: "c42, c51" },
    { bangumi: "https://example.com/character/12" }, { anilist: "https://anilist.co/anime/12" },
  ]) assert.equal(parseNominationCharacter(JSON.stringify({ kind: "new", works: [], refs: [], source_inputs })).success, false);
});

test("source selection deduplicates links and IDs and replaces the one VNDB reference", () => {
  assert.equal(mergeNominationSourceIds("anilist", "https://anilist.co/character/42/character\n51", ["42", "64"]), "42\n51\n64");
  assert.equal(mergeNominationSourceIds("bangumi", "https://bgm.tv/character/3，7", ["8"]), "3\n7\n8");
  assert.equal(mergeNominationSourceIds("vndb", "https://vndb.org/c42", ["c51"]), "c51");
});

test("stored snapshots strip transient UI state and never save error or submission metadata", () => {
  const saved = snapshot();
  const withUiState = { ...saved, drafts: [{ ...saved.drafts[0], state: "submitting", expanded: true, error: "temporary" }] };
  const raw = serializeNominationDrafts(withUiState);
  assert.equal(raw.includes("submitting"), false);
  assert.equal(raw.includes("expanded"), false);
  assert.equal(raw.includes("temporary"), false);
});
