"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { VoteImage } from "@/components/vote-image";
import type { ResultDetail } from "@/lib/competition-results";
import { ResultStandingsTable } from "@/components/result-standings-table";
import { groupResultPlacements } from "@/lib/result-display-groups";
import { RESULT_IMAGE_HEIGHT, RESULT_IMAGE_WIDTH, resultImageHref } from "@/lib/result-image";
import { cn } from "@/lib/utils";

const scrollAreaClass = "min-h-0 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain";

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
      case "ArrowRight": next = (index + 1) % tabs.length; break;
      case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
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
      <div className="flex max-h-96 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card sm:max-h-[27rem]">
        {hasGroups ? (
          <>
            <div role="tablist" aria-label="排名分组" aria-orientation="horizontal" onKeyDown={handleTabKeys}
              className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/35 p-1">
              {tabs.map(tab => (
                <button key={tab.id} type="button" role="tab"
                  id={labelId + "-tab-" + tab.id} aria-controls={labelId + "-panel-" + tab.id}
                  aria-selected={tab.id === activeId} tabIndex={tab.id === activeId ? 0 : -1}
                  onClick={() => setSelected(tab.id)}
                  className={cn("shrink-0 whitespace-nowrap rounded-lg px-2 py-2 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3 sm:text-sm",
                    tab.id === activeId ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:bg-card/60")}>
                  {tab.label}
                </button>
              ))}
            </div>
            {tabs.map(tab => (
              <div key={tab.id} role="tabpanel" id={labelId + "-panel-" + tab.id}
                tabIndex={tab.id === activeId ? 0 : -1} className={scrollAreaClass}
                aria-labelledby={labelId + "-tab-" + tab.id} hidden={tab.id !== activeId}>
                {tab.id === activeId && <ResultStandingsTable placements={tab.placements} />}
              </div>
            ))}
          </>
        ) : <div className={scrollAreaClass} tabIndex={0}><ResultStandingsTable placements={result.placements} /></div>}
      </div>
    </section>
  );
}
