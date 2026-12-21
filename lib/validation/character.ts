import { z } from "zod";
import { CHARACTER_SOURCES } from "@/lib/character-search/types";
import { displayWorkConfigError } from "@/lib/character-display-works";
import type { CharacterExternalRef } from "@/lib/types";

const positiveId = /^[1-9][0-9]*$/;
const characterIdByProvider = {
  bangumi: positiveId,
  anilist: positiveId,
  vndb: /^c[1-9][0-9]*$/,
};

export function normalizeExternalCharacterId(provider: CharacterExternalRef["provider"], raw: string) {
  const id = raw.trim();
  return characterIdByProvider[provider].test(id) ? id : null;
}

export const characterCatalogQuery = z.object({
  query: z.string().trim().max(100),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const characterListPage = z.string().regex(/^[1-9][0-9]*$/)
  .pipe(z.coerce.number().int().max(2147483647)).catch(1);

function namedReference(idPattern: RegExp, invalidIdMessage: string) {
  return z.object({
    name: z.string().trim().min(1, "请填写名称。"),
    vndb_id: z.string().trim().regex(idPattern, invalidIdMessage).optional(),
  });
}

export const characterProfileEdit = z.object({
  id: z.string().uuid(),
  updatedAt: z.string().datetime({ offset: true }),
  name_zh: z.string().trim().min(1, "请填写中文主显示名。"),
  name_original: z.string().trim().min(1).nullable(),
  name_variants: z.array(z.string().trim().min(1)),
  avatar_path: z.string().nullable(),
  metadata: z.object({
    description: z.string().trim().optional(),
    works: z.array(namedReference(/^v[1-9][0-9]*$/, "作品 ID 应为 v 加正整数。").extend({ display_order: z.union([z.literal(1), z.literal(2), z.null()]).optional() }))
      .min(1, "请至少填写一个所属作品。"),
    custom_display_works: z.array(z.object({ name: z.string().trim().min(1).max(300), display_order: z.union([z.literal(1), z.literal(2)]) })).max(2).optional(),
    voice_actors: z.array(namedReference(/^s[1-9][0-9]*$/, "声优 ID 应为 s 加正整数。")),
  }).superRefine((metadata, ctx) => {
    const error = displayWorkConfigError(metadata);
    if (error) ctx.addIssue({ code: "custom", message: error });
  }),
  external_refs: z.array(z.object({
    provider: z.enum(CHARACTER_SOURCES),
    external_id: z.string().trim(),
  })).superRefine((refs, ctx) => {
    for (const ref of refs) {
      if (!normalizeExternalCharacterId(ref.provider, ref.external_id)) {
        ctx.addIssue({ code: "custom", message: `外部角色 ID 无效（${ref.provider}）。` });
      }
    }
    if (new Set(refs.filter(ref => ref.provider === "vndb").map(ref => ref.external_id)).size > 1) {
      ctx.addIssue({ code: "custom", message: "一个角色至多关联一个 VNDB CID。" });
    }
  }),
});

export const characterProfileCreate = characterProfileEdit.omit({ updatedAt: true });
