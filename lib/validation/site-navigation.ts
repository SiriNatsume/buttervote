import { z } from "zod";
import { HISTORY_TARGET_TYPES, SITE_SECTIONS, historyTargetKey } from "@/lib/navigation-layout";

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

export const navigationLayoutSchema = z.object({
  version: z.literal(1),
  items: z.array(z.object({ section: z.enum(SITE_SECTIONS), visible: z.boolean() })).length(SITE_SECTIONS.length),
  historyItems: z.array(z.object({
    targetType: z.enum(HISTORY_TARGET_TYPES),
    targetId: z.string().uuid(),
    label: z.string().trim().max(160).nullable().transform(label => label || null),
  })),
}).superRefine((value, ctx) => {
  if (new Set(value.items.map(item => item.section)).size !== SITE_SECTIONS.length) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "一级导航项必须完整且唯一。" });
  }
  if (new Set(value.historyItems.map(historyTargetKey)).size !== value.historyItems.length) {
    ctx.addIssue({ code: "custom", path: ["historyItems"], message: "历史赛事列表不能包含重复的目标。" });
  }
});
