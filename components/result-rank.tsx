import { formatResultRank } from "@/lib/competition-results";
import { contestRankStyles } from "@/lib/contest-rank-styles";
import { cn } from "@/lib/utils";

export function ResultRank({ from, to, className }: { from: number; to: number; className?: string }) {
  const rankStyle = contestRankStyles[from - 1];
  return (
    <span className={cn(
      "inline-block max-w-full font-semibold tabular-nums text-lg text-primary",
      rankStyle && "min-w-16 rounded-md border px-2 py-0.5 text-center",
      rankStyle?.row,
      rankStyle?.badge,
      className,
    )}>
      {formatResultRank(from, to)}
    </span>
  );
}
