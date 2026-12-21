import { z } from "zod";
import { HISTORY_TARGET_TYPES, SITE_SECTIONS, historyTargetKey, type NavigationLayout } from "@/lib/navigation-layout";

export const siteNavigationSettingsSchema = z.object({
  resultsGroupId: z.string().uuid().nullable(),
  resultsContestId: z.string().uuid().nullable().optional(),
  resultsGroupIds: z.array(z.string().uuid()).optional(),
  resultsContestIds: z.array(z.string().uuid()).optional(),
  nominationContestId: z.string().uuid().nullable().default(null),
}).refine((value) => !value.resultsGroupId || !value.resultsContestId, {
  message: "赛程结果只能设置一个默认入口。",
});

export const siteNavigationFormSchema = z.object({
  resultsGroupId: z.union([z.string().uuid(), z.literal("none")]),
  resultsContestId: z.union([z.string().uuid(), z.literal("none")]).default("none"),
  nominationContestId: z.union([z.string().uuid(), z.literal("none")]).optional(),
}).refine((value) => value.resultsGroupId === "none" || value.resultsContestId === "none", {
  message: "赛程结果只能设置一个默认入口。",
});

const historyItemsSchema = z.array(z.object({
  targetType: z.enum(HISTORY_TARGET_TYPES),
  targetId: z.string().uuid(),
  label: z.string().trim().max(160).nullable().transform(label => label || null),
})).refine(items => new Set(items.map(historyTargetKey)).size === items.length, "赛事历史列表不能包含重复的目标。");

const currentLayout = z.object({
  version: z.literal(2),
  items: z.array(z.object({ section: z.enum(SITE_SECTIONS), visible: z.boolean() }))
    .length(SITE_SECTIONS.length)
    .refine(items => new Set(items.map(item => item.section)).size === SITE_SECTIONS.length, "一级导航项必须完整且唯一。"),
  historyItems: historyItemsSchema,
});

const legacySections = [...SITE_SECTIONS, "hall-of-fame"] as const;
const legacyLayout = z.object({
  version: z.literal(1),
  items: z.array(z.object({ section: z.enum(legacySections), visible: z.boolean() }))
    .length(legacySections.length)
    .refine(items => new Set(items.map(item => item.section)).size === legacySections.length, "一级导航项必须完整且唯一。"),
  historyItems: historyItemsSchema,
}).transform(({ items, historyItems }): NavigationLayout => {
  const hallVisible = items.some(item => item.section === "hall-of-fame" && item.visible);
  return {
    version: 2,
    items: items.flatMap(({ section, visible }) => section === "hall-of-fame" ? [] : [{
      section,
      visible: visible || (section === "history" && hallVisible),
    }]),
    historyItems,
  };
});

export const navigationLayoutSchema = z.union([currentLayout, legacyLayout]);
