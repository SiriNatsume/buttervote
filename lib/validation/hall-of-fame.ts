import { z } from "zod";

const optionalUuid = (message: string) =>
  z.preprocess(value => typeof value === "string" ? value.trim() || null : value ?? null,
    z.string().uuid(message).nullable());

const journeyText = (max: number) => z.string().trim().max(max).refine(value => !/[\r\n]/.test(value), "每场比赛须为单行文字。");

export const hallOfFameJourneySchema = z.array(z.object({
  stage: journeyText(160).refine(Boolean, "请填写比赛阶段。"),
  opponentCharacterId: z.string().uuid().nullable(),
  score: journeyText(100).refine(Boolean, "请填写比赛比分或名次及得分。"),
}).strict());

export const hallOfFameEntryInputSchema = z.object({
  entryId: optionalUuid("冠军殿堂条目 ID 无效。"),
  resultId: z.string().trim().uuid("请选择有效的最终排名。"),
  reviewedCharacterId: optionalUuid("冠军角色 ID 无效。"),
  titleOverride: z.string().trim().max(160, "赛事标题不能超过 160 个字符。").transform(value => value || null),
  workName: z.string().trim().max(200, "作品名称不能超过 200 个字符。"),
  championCommentary: z.string().trim().max(2000, "夺冠评述不能超过 2000 个字符。").optional(),
  historicalJourney: hallOfFameJourneySchema.optional(),
  useResultPoster: z.enum(["true", "false"]).transform(value => value === "true"),
});

export const hallOfFameEntryIdSchema = z.string().uuid("冠军殿堂条目 ID 无效。");

export const hallOfFameOrderSchema = z
  .array(z.string().uuid("排序中包含无效的条目 ID。"))
  .min(1, "排序数据不能为空。")
  .max(500, "一次最多调整 500 个条目。")
  .refine(entryIds => new Set(entryIds).size === entryIds.length, {
    message: "排序数据包含重复条目。",
  });

export function getValidationMessage(error: z.ZodError) {
  return error.issues[0]?.message ?? "提交的数据无效。";
}
