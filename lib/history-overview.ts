import { z } from "zod";

export const HISTORY_OVERVIEW_SETTING = "site_history_overview";

export const historyOverviewSchema = z.object({
  resultIds: z.array(z.string().uuid().transform(id => id.toLowerCase()))
    .refine(ids => new Set(ids).size === ids.length, "最终排名不能重复收录。"),
});
