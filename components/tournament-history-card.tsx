import Link from "next/link";
import { CharacterName } from "@/components/character-name";
import { ResultRank } from "@/components/result-rank";
import { VoteCandidateThumb } from "@/components/vote-candidate-thumb";
import { VoteImage } from "@/components/vote-image";
import { resultDestinationHref, type ResultDetail } from "@/lib/competition-results";
import { RESULT_IMAGE_HEIGHT, RESULT_IMAGE_WIDTH, resultImageHref } from "@/lib/result-image";
import { formatDate } from "@/lib/time";
import { cn } from "@/lib/utils";

export function TournamentHistoryCard({ result }: { result: ResultDetail }) {
  const destination = resultDestinationHref(result.page?.slug, result.homepage_group_id);
  const champions = result.placements.filter(row => row.rank_from === 1);
  const finalists = result.placements.filter(row => row.rank_from >= 2 && row.rank_from <= 4);
  return (
    <article className={cn("grid min-w-0 content-center gap-x-3 gap-y-3 rounded-2xl border bg-card p-3 sm:gap-x-5 sm:p-4",
      result.has_image ? "grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[9rem_minmax(0,1fr)] lg:grid-cols-[10.5rem_minmax(0,1fr)]" : "grid-cols-1")}>
      {result.has_image && (
        <VoteImage src={resultImageHref(result.id, result.revision)} alt={`${result.title}海报`}
          width={RESULT_IMAGE_WIDTH} height={RESULT_IMAGE_HEIGHT} loading="lazy"
          className={cn("row-span-2 h-auto w-full self-start rounded-xl", finalists.length > 0 && "sm:row-span-3")} />
      )}
      <header className="min-w-0 space-y-0.5 self-center sm:self-start">
        <h2 className="break-words text-base font-semibold leading-snug sm:text-lg">
          {destination ? <Link href={destination} prefetch={false} className="text-primary underline-offset-4 hover:underline">{result.title}</Link> : result.title}
        </h2>
        {result.event_date && <time dateTime={result.event_date} className="block text-sm text-muted-foreground">{formatDate(result.event_date)}</time>}
      </header>
      <ul aria-label="冠军" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3">
        {champions.map(row => {
          const works = row.work_names.join("、");
          return (
            <li key={row.id} className="flex min-w-0 max-w-full items-center gap-2 sm:gap-3">
              <VoteCandidateThumb candidate={{ name: row.name, image_path: row.avatar_path }} show className="size-11 rounded-lg sm:size-16" />
              <div className="min-w-0 flex-1 space-y-1">
                <ResultRank from={row.rank_from} to={row.rank_to} className="min-w-0 px-1.5 py-0 text-xs" />
                <CharacterName name={row.name} characterId={row.character_id} className="block break-words text-xl font-semibold leading-tight no-underline hover:underline sm:text-3xl" />
                {works && <p className="truncate text-xs text-muted-foreground sm:text-sm" title={works}>{works}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {finalists.length > 0 && (
        <ul aria-label="第二至第四名" className={cn("grid min-w-0 grid-cols-3 gap-2 border-t pt-3 sm:gap-4", result.has_image && "col-span-2 sm:col-span-1")}>
          {finalists.map(row => {
            const works = row.work_names.join("、");
            return (
              <li key={row.id} className="flex min-w-0 flex-col items-start gap-1.5 min-[420px]:flex-row min-[420px]:items-center sm:gap-2">
                <VoteCandidateThumb candidate={{ name: row.name, image_path: row.avatar_path }} show compact className="size-8 rounded-md sm:size-10" />
                <div className="min-w-0 max-w-full flex-1 space-y-0.5">
                  <ResultRank from={row.rank_from} to={row.rank_to} className="min-w-0 px-1.5 py-0 text-[11px]" />
                  <CharacterName name={row.name} characterId={row.character_id} className="block break-words text-xs font-medium leading-snug no-underline hover:underline sm:text-sm" />
                  {works && <p className="truncate text-[11px] text-muted-foreground sm:text-xs" title={works}>{works}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
