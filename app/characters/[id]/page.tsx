import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { ExternalLink, UserRound } from "lucide-react";
import { TablePagination } from "@/components/table-pagination";
import { VoteImage } from "@/components/vote-image";
import { loadPublicCharacterContestHistory, loadPublicCharacterPlacements } from "@/lib/character-history";
import { CHARACTER_SOURCE_LABELS, CHARACTER_SOURCE_URLS as refBase } from "@/lib/character-search/types";
import { getCharacterProfile, getPublicCharacterTournamentAvatar } from "@/lib/characters";
import { formatResultRank, resultDestinationHref } from "@/lib/competition-results";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { resultImageHref } from "@/lib/result-image";
import { formatDate } from "@/lib/time";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pollPage?: string | string[] }>;
};

const loadProfile = cache(async (id: string) => {
  const parsed = z.string().uuid().safeParse(id);
  return parsed.success ? getCharacterProfile(parsed.data) : null;
});

export async function generateMetadata({ params }: Pick<PageProps, "params">): Promise<Metadata> {
  const profile = await loadProfile((await params).id);
  return profile ? { title: `${profile.name_zh} | Butter Vote` } : {};
}

function VndbReferences({ entries }: {
  entries: Array<{ name: string; vndb_id?: string }>;
}) {
  return (
    <ul className="space-y-1.5 text-sm leading-relaxed">
      {entries.map((item, index) => (
        <li key={`${item.name}-${index}`} className="break-words">
          {item.vndb_id ? (
            <a href={`${refBase.vndb}${encodeURIComponent(item.vndb_id)}`} target="_blank" rel="noreferrer"
              className="underline decoration-primary/45 underline-offset-4 hover:text-primary">
              {item.name}<ExternalLink className="ml-1.5 inline size-3" aria-hidden="true" />
            </a>
          ) : item.name}
        </li>
      ))}
    </ul>
  );
}

export default async function CharacterProfilePage({ params, searchParams }: PageProps) {
  const [route, query] = await Promise.all([params, searchParams]);
  const profile = await loadProfile(route.id);
  if (!profile) return notFound();

  const pageNumber = z.coerce.number().int().positive().safeParse(query.pollPage);
  const [placements, history, avatarPath] = await Promise.all([
    loadPublicCharacterPlacements(profile.id),
    loadPublicCharacterContestHistory(profile.id, pageNumber.success ? pageNumber.data : 1),
    profile.avatar_path || getPublicCharacterTournamentAvatar(profile.id),
  ]);
  const avatar = getPublicImageUrl(avatarPath);
  const pollPageHref = (page: number) => `/characters/${profile.id}${page > 1 ? `?pollPage=${page}` : ""}#poll-history`;
  const refs = [...profile.character_external_refs].sort((a, b) =>
    a.provider.localeCompare(b.provider) || a.external_id.localeCompare(b.external_id),
  );

  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
      <header className="butter-panel grid min-w-0 gap-6 p-5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:p-7">
        <div className="aspect-square w-full max-w-40 overflow-hidden rounded-xl bg-muted">
          {avatar ? (
            <VoteImage src={avatar} alt={`${profile.name_zh}的头像`} width={160} height={160}
              maxWidth={512} sizes="160px" className="size-full object-cover" />
          ) : (
            <div className="butter-placeholder flex size-full items-center justify-center">
              <UserRound className="size-12" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <h1 className="break-words text-3xl font-semibold leading-tight sm:text-4xl">{profile.name_zh}</h1>
            {profile.name_original && profile.name_original !== profile.name_zh && (
              <p className="break-words text-lg text-muted-foreground">{profile.name_original}</p>
            )}
            {profile.name_variants.length > 0 && (
              <p className="break-words text-sm text-muted-foreground">译名 {profile.name_variants.join("、")}</p>
            )}
          </div>
          {profile.metadata.description && (
            <p className="whitespace-pre-wrap break-words text-sm leading-7">{profile.metadata.description}</p>
          )}
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div className="min-w-0">
              <h2 className="mb-1 text-sm font-semibold text-muted-foreground">所属作品</h2>
              <VndbReferences entries={profile.metadata.works} />
            </div>
            {profile.metadata.voice_actors.length > 0 && (
              <div className="min-w-0">
                <h2 className="mb-1 text-sm font-semibold text-muted-foreground">配音演员</h2>
                <VndbReferences entries={profile.metadata.voice_actors} />
              </div>
            )}
          </div>
          {refs.length > 0 && (
            <ul aria-label="外部角色资料" className="flex flex-wrap gap-2">
              {refs.map(ref => (
                <li key={`${ref.provider}:${ref.external_id}`}>
                  <a href={`${refBase[ref.provider]}${encodeURIComponent(ref.external_id)}`}
                    target="_blank" rel="noreferrer"
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md border bg-background/60 px-2.5 text-xs hover:bg-accent">
                    {CHARACTER_SOURCE_LABELS[ref.provider]} <span>{ref.external_id}</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      <section aria-labelledby="standings-heading" className="space-y-3">
        <h2 id="standings-heading" className="text-xl font-semibold">历届最终排名</h2>
        {placements.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">暂无已发布的最终排名。</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {placements.map(placement => {
              const href = resultDestinationHref(placement.page_slug, placement.homepage_group_id);
              return (
                <li key={placement.result_id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                  {placement.has_image && (
                    // eslint-disable-next-line @next/next/no-img-element -- This image endpoint checks the board's publication status.
                    <img src={resultImageHref(placement.result_id, placement.revision)} alt={placement.title + "海报"}
                      width={48} height={64} loading="lazy" className="aspect-[3/4] w-12 shrink-0 rounded-md object-cover" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    {href ? (
                      <Link href={href} className="break-words font-semibold text-primary underline-offset-2 hover:underline">
                        {placement.title}
                      </Link>
                    ) : <p className="break-words font-semibold">{placement.title}</p>}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      {placement.event_date && (
                        <time dateTime={placement.event_date}>{formatDate(placement.event_date)}</time>
                      )}
                      {placement.finish_stage && <span>{placement.finish_stage}</span>}
                    </div>
                  </div>
                  <div className="shrink-0 whitespace-nowrap text-right font-semibold tabular-nums text-primary">
                    <span className="text-lg">{formatResultRank(placement.rank_from, placement.rank_to)}</span>
                    <span className="ml-1 text-xs">名</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section id="poll-history" aria-labelledby="poll-history-heading" className="scroll-mt-24 space-y-3">
        <h2 id="poll-history-heading" className="text-xl font-semibold">站内投票成绩</h2>
        {history.items.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">暂无公开投票成绩。</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {history.items.map(poll => (
              <li key={poll.id} className="grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0 space-y-1">
                  <Link href={`/contests/${poll.id}/results`} className="break-words font-medium hover:underline">{poll.title}</Link>
                  <p className="text-sm text-muted-foreground"><time dateTime={poll.date}>{formatDate(poll.date)}</time></p>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {poll.candidates.map(candidate => (
                    <li key={candidate.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums sm:justify-end">
                      {(poll.candidates.length > 1 || candidate.name !== profile.name_zh) &&
                        <span className="break-words text-muted-foreground">{candidate.name}</span>}
                      <span className="font-medium">第 {candidate.rank} 名</span>
                      <span className="text-muted-foreground">{candidate.score} 分</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {history.totalPages > 1 && (
          <TablePagination label="站内投票履历分页" itemCount={history.items.length} totalCount={history.totalCount}
            pageLabel={`第 ${history.page} / ${history.totalPages} 页`}
            previousHref={history.page > 1 ? pollPageHref(history.page - 1) : null}
            nextHref={history.page < history.totalPages ? pollPageHref(history.page + 1) : null} />
        )}
        {history.calling.length > 0 && (
          <div className="rounded-xl border bg-card p-4">
            <h3 className="text-sm font-medium">唱票进度</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {history.calling.map(poll => (
                <li key={poll.id}>
                  <Link href={`/contests/${poll.id}/results`} className="break-words underline underline-offset-2">{poll.title}</Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </main>
  );
}
