import Link from "next/link";
import { UserRound } from "lucide-react";
import { VoteImage } from "@/components/vote-image";
import type { ResultDetail } from "@/lib/competition-results";
import { ResultRank } from "@/components/result-rank";
import { getPublicImageUrl } from "@/lib/image/image-url";

export function ResultStandingsTable({ placements }: { placements: ResultDetail["placements"] }) {
  if (placements.length === 0) {
    return <p className="p-3 text-sm text-muted-foreground">此分组暂无选手。</p>;
  }
  return (
    <table aria-label="排名明细" className="w-full table-fixed text-left text-sm leading-tight">
      <colgroup><col /><col className="w-28 sm:w-32" /></colgroup>
      <thead className="sr-only">
        <tr><th scope="col">角色</th><th scope="col">名次</th></tr>
      </thead>
      <tbody className="divide-y">
        {placements.map(row => {
          const avatar = getPublicImageUrl(row.avatar_path);
          const works = row.work_names.join("、");
          return (
            <tr key={row.id}>
              <td className="px-1.5 py-1.5 sm:px-3">
                <div className="flex items-center gap-1.5 sm:gap-2.5">
                  <div className="size-7 shrink-0 overflow-hidden rounded-md bg-muted min-[360px]:size-8 sm:size-9">
                    {avatar ? (
                      <VoteImage src={avatar} alt="" width={36} height={36} maxWidth={128}
                        sizes="(min-width: 640px) 36px, 32px" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <div className="butter-placeholder flex size-full items-center justify-center">
                        <UserRound className="size-4" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {row.character_id ? (
                      <Link href={"/characters/" + row.character_id} className="block break-words text-[15px] font-semibold leading-snug hover:underline sm:text-base">
                        {row.name}
                      </Link>
                    ) : <span className="block break-words text-[15px] font-semibold leading-snug sm:text-base">{row.name}</span>}
                    {works && <span title={works} className="block truncate text-xs leading-tight text-muted-foreground">{works}</span>}
                  </div>
                </div>
              </td>
              <td className="px-1.5 py-1.5 text-right sm:px-3">
                <ResultRank from={row.rank_from} to={row.rank_to} className={row.rank_from === row.rank_to ? "text-base sm:text-lg" : "text-sm sm:text-base"} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
