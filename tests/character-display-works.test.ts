import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CandidateCard } from "../components/candidate-card";
import { displayWorkConfigError, getDisplayWorkNames, normalizeDisplayWorks, type DisplayWorksConfig } from "../lib/character-display-works";
import { parseNominationCharacter, nominationCharacterFields } from "../lib/validation/nomination-character";

test("legacy display works use the first two associated works without changing metadata", () => {
  const legacy = { works: [{ name: "First" }, { name: "Second" }, { name: "Third" }] };
  assert.deepEqual(getDisplayWorkNames(legacy), ["First", "Second"]);
  assert.deepEqual(legacy.works, [{ name: "First" }, { name: "Second" }, { name: "Third" }]);
});

test("custom and associated display works share an ordered pair and follow renames", () => {
  const config: DisplayWorksConfig = {
    works: [{ name: "Unselected", display_order: null }, { name: "Original", display_order: 2 }],
    custom_display_works: [{ name: "Custom", display_order: 1 }],
  };
  assert.equal(displayWorkConfigError(config), null);
  assert.deepEqual(getDisplayWorkNames(config), ["Custom", "Original"]);
  config.works[1].name = "Renamed";
  assert.deepEqual(getDisplayWorkNames(config), ["Custom", "Renamed"]);
  assert.ok(displayWorkConfigError({ ...config, works: [{ name: "Unselected", display_order: 1 }] }));
  assert.ok(displayWorkConfigError({ works: [{ name: "Original", display_order: null }], custom_display_works: [] }));
  assert.ok(displayWorkConfigError({ works: [{ name: "Original", display_order: 2 }], custom_display_works: [] }));
  assert.ok(displayWorkConfigError({ works: [{ name: "Custom", display_order: 2 }], custom_display_works: config.custom_display_works }));
});

test("nomination proposals retain the selected works and custom ordering on admission", () => {
  const config = normalizeDisplayWorks({ works: [{ name: "First", vndb_id: "v1" }, { name: "Second" }, { name: "Third" }] });
  const input = { kind: "new", refs: [{ provider: "vndb", external_id: "c1" }], ...config };
  const parsed = parseNominationCharacter(JSON.stringify(input));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.deepEqual(nominationCharacterFields(parsed.data).proposed_character?.works, config.works);
  assert.deepEqual(nominationCharacterFields(parsed.data).proposed_character?.custom_display_works, []);
});

test("candidate cards display primary works independently of description visibility", () => {
  const candidate = {
    id: "fixture",
    name: "Character",
    description: "Hidden description",
    image_path: null,
    nominator_display_name: null,
    displayWorks: ["First custom", "Second work"],
  };
  const html = renderToStaticMarkup(createElement(CandidateCard, { candidate, showImage: false, showDescription: false }));
  assert.match(html, /First custom、Second work/);
  assert.doesNotMatch(html, /Hidden description/);
});
