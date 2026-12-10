import { z } from "zod";
import { CHARACTER_SOURCES } from "@/lib/character-search/types";
import { normalizeExternalCharacterId } from "@/lib/validation/character";
import type { Json } from "@/lib/types";

export const nominationExternalRef = z.object({
  provider: z.enum(CHARACTER_SOURCES),
  external_id: z.string(),
}).refine(ref => normalizeExternalCharacterId(ref.provider, ref.external_id) === ref.external_id,
  "外部角色 ID 无效。");

export const nominationCharacterSelection = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("existing"),
    id: z.string().uuid(),
    name: z.string().max(300),
    avatarPath: z.string().max(500).nullable(),
  }),
  z.object({
    kind: z.literal("new"),
    name_original: z.string().trim().max(300).optional(),
    works: z.array(z.object({ name: z.string().trim().min(1).max(300) })).max(30),
    refs: z.array(nominationExternalRef).max(20),
  }),
]);

export type NominationCharacterSelection = z.infer<typeof nominationCharacterSelection>;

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
  try {
    return nominationCharacterSelection.nullable().safeParse(value ? JSON.parse(String(value)) : null);
  } catch {
    return nominationCharacterSelection.safeParse(null);
  }
}

export function nominationCharacterFields(selection: NominationCharacterSelection | null | undefined) {
  return {
    selected_character_id: selection?.kind === "existing" ? selection.id : null,
    proposed_character: selection?.kind === "new" ? {
      name_original: selection.name_original,
      works: selection.works,
      refs: selection.refs,
    } : null,
  };
}
