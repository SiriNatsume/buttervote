import { z } from "zod";

const rank = z.number().int().min(1).max(2147483647);
const resultDisplayGroupSchema = z.object({
  from: rank,
  to: rank.nullable(),
  label: z.string().trim().min(1).max(80),
}).refine(group => group.to === null || group.to >= group.from, {
  message: "分组结束名次不能小于起始名次。",
});

export type ResultDisplayGroup = z.infer<typeof resultDisplayGroupSchema>;

export const resultDisplayGroupsSchema = z.array(resultDisplayGroupSchema).refine(groups => {
  const ordered = [...groups].sort((a, b) => a.from - b.from);
  return ordered.every((group, index) => index === 0 ||
    (ordered[index - 1].to ?? Number.POSITIVE_INFINITY) < group.from);
}, "分组名次区间不能重叠。");

export function groupResultPlacements<T extends { rank_from: number; rank_to: number }>(
  placements: T[], groups: ResultDisplayGroup[],
) {
  const tabs = groups.map((group, index) => ({
    id: String(index), label: group.label, placements: [] as T[],
  }));
  const remaining: T[] = [];
  for (const placement of placements) {
    const index = groups.findIndex(group =>
      placement.rank_from >= group.from && (group.to === null || placement.rank_from <= group.to));
    if (index < 0) remaining.push(placement);
    else tabs[index].placements.push(placement);
  }
  if (remaining.length > 0) tabs.push({ id: "other", label: "其他", placements: remaining });
  return tabs;
}
