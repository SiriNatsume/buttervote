"use client";

import Link from "next/link";
import { useId, useState, type KeyboardEvent } from "react";
import { UserRound } from "lucide-react";
import { VoteImage } from "@/components/vote-image";
import { formatResultRank, type ResultDetail } from "@/lib/competition-results";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { groupResultPlacements } from "@/lib/result-display-groups";
import { RESULT_IMAGE_HEIGHT, RESULT_IMAGE_WIDTH, resultImageHref } from "@/lib/result-image";
import { cn } from "@/lib/utils";

function StandingsTable({ placements }: { placements: ResultDetail["placements"] }) {
  if (placements.length === 0) {
    return <p className="p-3 text-sm text-muted-foreground">此分组暂无选手。</p>;
  }
  return (
    <table aria-label="排名明细" className="w-full table-fixed text-left text-sm leading-tight">
      <colgroup><col /><col className="w-20 sm:w-28" /></colgroup>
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
                  <div className="min-w-0 space-y-0.5">
                    {row.character_id ? (
                      <Link href={"/characters/" + row.character_id} className="block break-words text-[15px] font-semibold leading-snug hover:underline sm:text-base">
                        {row.name}
                      </Link>
                    ) : <span className="block break-words text-[15px] font-semibold leading-snug sm:text-base">{row.name}</span>}
                    {works && <span title={works} className="line-clamp-2 break-words text-xs leading-tight text-muted-foreground">{works}</span>}
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap px-1.5 py-1.5 text-right font-semibold tabular-nums text-primary sm:px-3">
                <span className="text-base sm:text-lg">{formatResultRank(row.rank_from, row.rank_to)}</span>
                <span className="ml-1 text-xs">名</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const scrollAreaClass = "max-h-96 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-h-[27rem]";

export function ResultStandings({ result }: { result: ResultDetail }) {
  const labelId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const hasGroups = result.display_groups.length > 0;
  const tabs = hasGroups ? groupResultPlacements(result.placements, result.display_groups) : [];
  const activeId = tabs.some(tab => tab.id === selected) ? selected : tabs[0]?.id;

  function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex(tab => tab.id === activeId);
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = (index + 1) % tabs.length; break;
      case "ArrowUp": next = (index + tabs.length - 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setSelected(tabs[next].id);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <section className={cn("result-standings min-w-0", result.has_image && "lg:flex lg:items-start lg:gap-4")} aria-label="最终排名">
      {result.has_image && (
        <VoteImage src={resultImageHref(result.id, result.revision)} alt={result.title + "海报"}
          width={RESULT_IMAGE_WIDTH} height={RESULT_IMAGE_HEIGHT} loading="lazy"
          className="hidden h-auto max-w-[20.25rem] shrink-0 rounded-xl lg:block lg:w-1/4 xl:w-[36%]" />
      )}
      <div className={cn("min-w-0 flex-1 overflow-hidden rounded-xl border bg-card",
        hasGroups && "grid grid-cols-[5rem_minmax(0,1fr)] min-[360px]:grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[9rem_minmax(0,1fr)]",
        hasGroups && result.has_image && "lg:max-xl:grid-cols-[5.5rem_minmax(0,1fr)]")}>
        {hasGroups ? (
          <>
            <div role="tablist" aria-label="排名分组" aria-orientation="vertical" onKeyDown={handleTabKeys}
              className={cn(scrollAreaClass, "flex flex-col gap-1 border-r bg-muted/35 p-1")}>
              {tabs.map(tab => (
                <button key={tab.id} type="button" role="tab"
                  id={labelId + "-tab-" + tab.id} aria-controls={labelId + "-panel-" + tab.id}
                  aria-selected={tab.id === activeId} tabIndex={tab.id === activeId ? 0 : -1}
                  onClick={() => setSelected(tab.id)}
                  className={cn("flex shrink-0 items-center justify-between gap-1 rounded-lg px-1 py-2 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[360px]:px-2 sm:text-sm",
                    tab.id === activeId ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:bg-card/60")}>
                  <span className="min-w-0 break-words">{tab.label}</span>
                  <span className="shrink-0 tabular-nums text-xs opacity-75">{tab.placements.length}</span>
                </button>
              ))}
            </div>
            {tabs.map(tab => (
              <div key={tab.id} role="tabpanel" id={labelId + "-panel-" + tab.id}
                tabIndex={tab.id === activeId ? 0 : -1} className={scrollAreaClass}
                aria-labelledby={labelId + "-tab-" + tab.id} hidden={tab.id !== activeId}>
                {tab.id === activeId && <StandingsTable placements={tab.placements} />}
              </div>
            ))}
          </>
        ) : <div className={scrollAreaClass} tabIndex={0}><StandingsTable placements={result.placements} /></div>}
      </div>
    </section>
  );
}
