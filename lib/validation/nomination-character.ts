import { z } from "zod";
import { CHARACTER_SOURCE_LABELS, CHARACTER_SOURCES, type CharacterSource } from "@/lib/character-search/types";
import { normalizeExternalCharacterId } from "@/lib/validation/character";
import { displayWorkConfigError, normalizeDisplayWorks } from "@/lib/character-display-works";
import type { Json } from "@/lib/types";

export const nominationExternalRef = z.object({
  provider: z.enum(CHARACTER_SOURCES),
  external_id: z.string(),
}).refine(ref => normalizeExternalCharacterId(ref.provider, ref.external_id) === ref.external_id,
  "外部角色 ID 无效。");

export const nominationDisplayWorksSchema = z.object({
  works: z.array(z.object({
    name: z.string().trim().max(300),
    vndb_id: z.string().trim().max(100).optional(),
    display_order: z.union([z.literal(1), z.literal(2), z.null()]).optional(),
  })).max(30),
  custom_display_works: z.array(z.object({
    name: z.string().trim().min(1).max(300),
    display_order: z.union([z.literal(1), z.literal(2)]),
  })).max(2).optional(),
});

export const nominationCharacterSelection = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("existing"),
    id: z.string().uuid(),
    name: z.string().max(300),
    avatarPath: z.string().max(500).nullable(),
  }),
  z.object({
    kind: z.literal("new"),
    name_zh: z.string().trim().max(300).optional(),
    name_original: z.string().trim().max(300).optional(),
    name_variants: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
    ...nominationDisplayWorksSchema.shape,
    voice_actors: z.array(z.object({
      name: z.string().trim().max(300),
      vndb_id: z.string().trim().max(100).optional(),
    })).max(30).optional(),
    refs: z.array(nominationExternalRef).max(20),
    source_inputs: z.object({
      bangumi: z.string().max(2000).optional(),
      anilist: z.string().max(2000).optional(),
      vndb: z.string().max(500).optional(),
    }).optional(),
  }),
]);

export type NominationCharacterSelection = z.infer<typeof nominationCharacterSelection>;
export type ContestCharacterPolicy = "formal" | "optional" | "required";
type NewCharacter = Extract<NominationCharacterSelection, { kind: "new" }>;

const sourceHosts = {
  bangumi: ["bgm.tv", "bangumi.tv", "chii.in"],
  anilist: ["anilist.co"],
  vndb: ["vndb.org"],
};

export function nominationSourceInputs(selection: NewCharacter | null): NonNullable<NewCharacter["source_inputs"]> {
  return selection?.source_inputs ?? Object.fromEntries(CHARACTER_SOURCES.map(provider => [provider,
    selection?.refs.filter(ref => ref.provider === provider).map(ref => ref.external_id).join("\n") ?? "",
  ]));
}

export function readNominationSourceId(provider: CharacterSource, entry: string) {
  const id = normalizeExternalCharacterId(provider, entry);
  if (id) return id;
  try {
    const url = new URL(entry);
    if (!["http:", "https:"].includes(url.protocol) ||
      !sourceHosts[provider].includes(url.hostname.replace(/^www\./, ""))) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (provider === "vndb") {
      return parts.length === 1 ? normalizeExternalCharacterId(provider, parts[0]) : null;
    }
    return parts[0] === "character" && parts[1] ? normalizeExternalCharacterId(provider, parts[1]) : null;
  } catch {
    return null;
  }
}

export function nominationSourceEntries(input: string) {
  return input.split(/[\r\n,，、]+/).map(value => value.trim()).filter(Boolean);
}

export function mergeNominationSourceIds(provider: CharacterSource, input: string, ids: string[]) {
  if (provider === "vndb") return ids[0] ?? input;
  const entries = nominationSourceEntries(input).map(entry => readNominationSourceId(provider, entry) ?? entry);
  return [...new Set([...entries, ...ids])].join("\n");
}

function readSourceRefs(selection: NewCharacter) {
  const inputs = nominationSourceInputs(selection);
  const refs: NewCharacter["refs"] = [];
  for (const provider of CHARACTER_SOURCES) {
    const entries = nominationSourceEntries(inputs[provider] ?? "");
    const ids = new Set<string>();
    for (const entry of entries) {
      const id = readNominationSourceId(provider, entry);
      if (!id) return { error: `请填写有效的 ${CHARACTER_SOURCE_LABELS[provider]} 角色链接或 ID。` };
      ids.add(id);
    }
    if (provider === "vndb" && ids.size > 1) return { error: "VNDB 只能填写一个角色 CID。" };
    for (const id of ids) refs.push({ provider, external_id: id });
  }
  return refs.length > 20 ? { error: "最多可以填写 20 条外部角色来源。" } : { refs };
}

export function getNominationSourceError(selection: NominationCharacterSelection | null | undefined) {
  if (selection?.kind === "existing") return null;
  const sources = selection ? readSourceRefs(selection) : { refs: [] };
  return sources.error ?? (sources.refs?.length ? null : "新角色至少需要填写一个外部来源。");
}

export function readNominationCharacter(row: {
  name: string;
  selected_character_id?: string | null;
  proposed_character?: Json;
  image_path?: string | null;
}): NominationCharacterSelection | null {
  if (row.selected_character_id) return {
    kind: "existing", id: row.selected_character_id, name: row.name, avatarPath: row.image_path ?? null,
  };
  const draft = row.proposed_character;
  if (!draft || typeof draft !== "object" || Array.isArray(draft)) return null;
  const value = nominationCharacterSelection.safeParse({ kind: "new", works: [], refs: [], ...draft });
  return value.success ? value.data : null;
}

export function parseNominationCharacter(value: FormDataEntryValue | null) {
  const schema = nominationCharacterSelection.nullable().transform((selection, context) => {
    if (selection?.kind !== "new") return selection;
    for (const [items, label, pattern] of [
      [selection.works, "所属作品", /^v[1-9][0-9]*$/],
      [selection.voice_actors ?? [], "配音声优", /^s[1-9][0-9]*$/],
    ] as const) {
      if (items.some(item => !item.name || (item.vndb_id !== undefined && !pattern.test(item.vndb_id)))) {
        context.addIssue({ code: "custom", message: `请检查${label}的名称和 VNDB ID。` });
        return z.NEVER;
      }
    }
    const config = normalizeDisplayWorks(selection);
    const displayError = selection.works.length || selection.custom_display_works !== undefined ? displayWorkConfigError(config) : null;
    if (displayError) {
      context.addIssue({ code: "custom", message: displayError });
      return z.NEVER;
    }
    const sources = readSourceRefs(selection);
    if (!sources.refs) {
      context.addIssue({ code: "custom", message: sources.error });
      return z.NEVER;
    }
    return { ...selection, ...(selection.works.length || selection.custom_display_works !== undefined ? config : {}), refs: sources.refs };
  });
  try {
    return schema.safeParse(value ? JSON.parse(String(value)) : null);
  } catch {
    return schema.safeParse("");
  }
}

export function nominationCharacterFields(selection: NominationCharacterSelection | null | undefined, fallbackName?: string) {
  return {
    selected_character_id: selection?.kind === "existing" ? selection.id : null,
    proposed_character: selection?.kind === "new" ? {
      name_zh: selection.name_zh || fallbackName || undefined,
      name_original: selection.name_original || undefined,
      name_variants: selection.name_variants,
      works: selection.works,
      custom_display_works: selection.custom_display_works,
      voice_actors: selection.voice_actors,
      refs: selection.refs,
    } : null,
  };
}
