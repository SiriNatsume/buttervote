import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { z } from "zod";
import { ExternalLink, UserRound } from "lucide-react";
import { TablePagination } from "@/components/table-pagination";
import { CharacterContestHistoryCard } from "@/components/character-contest-history-card";
import { VoteImage } from "@/components/vote-image";
import { loadPublicCharacterContestHistory, loadPublicCharacterPlacements } from "@/lib/character-history";
import { CHARACTER_SOURCE_LABELS, CHARACTER_SOURCE_URLS as refBase } from "@/lib/character-search/types";
import { getCharacterProfile, getPublicCharacterTournamentAvatar } from "@/lib/characters";
import { loadCharacterMeasurements } from "@/lib/character-measurements";
import type { KanaMeasurements } from "@/lib/character-search/kana-measurements";
import { resultDestinationHref } from "@/lib/competition-results";
import { contestRankStyles, formatContestOrdinal } from "@/lib/contest-rank-styles";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { formatDate } from "@/lib/time";
import { cn } from "@/lib/utils";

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

type VoiceActors = Array<{ name: string; vndb_id?: string }>;

function CharacterDetails({ voiceActors, measurements }: {
  voiceActors: VoiceActors;
  measurements?: KanaMeasurements | null;
}) {
  const [month, day] = measurements?.birthday ?? [0, 0];
  const body = [
    measurements?.bust ? `B${measurements.bust}` : null,
    measurements?.waist ? `W${measurements.waist}` : null,
    measurements?.hips ? `H${measurements.hips}` : null,
  ].filter(Boolean).join(" / ");
  const fields = [
    { label: "生日", value: month ? `${month}月${day ? `${day}日` : ""}` : null },
    { label: "身高", value: measurements?.height ? `${measurements.height} cm` : null },
    { label: "三围", value: body ? `${body} cm` : null },
  ].filter(field => field.value);
  if (!voiceActors.length && !fields.length) return null;

  return (
    <section className="space-y-3 border-t pt-4">
      <h2 className="font-semibold">角色资料</h2>
      {voiceActors.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">配音声优</p>
          <VndbReferences entries={voiceActors} />
        </div>
      )}
      {fields.length > 0 && (
        <dl className="space-y-2 text-sm">
          {fields.map(field => (
            <div key={field.label} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2">
              <dt className="text-muted-foreground">{field.label}</dt>
              <dd className="min-w-0 break-words tabular-nums">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

async function ExtendedCharacterDetails({ cid, voiceActors }: { cid: string; voiceActors: VoiceActors }) {
  return <CharacterDetails voiceActors={voiceActors} measurements={await loadCharacterMeasurements(cid)} />;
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
  const vndbRef = refs.find(ref => ref.provider === "vndb");
  const voiceActors = profile.metadata.voice_actors;

  return (
    <main className="mx-auto grid w-full max-w-7xl items-start gap-6 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)]">
      <aside className="butter-panel min-w-0 space-y-5 p-4 sm:p-5" aria-label="角色档案">
        <div className="mx-auto aspect-square w-full max-w-56 overflow-hidden rounded-xl bg-muted lg:max-w-none">
          {avatar ? (
            <VoteImage src={avatar} alt={`${profile.name_zh}的头像`} width={320} height={320}
              maxWidth={512} sizes="(min-width: 1280px) 264px, (min-width: 1024px) 232px, 224px" className="size-full object-cover" />
          ) : (
            <div className="butter-placeholder flex size-full items-center justify-center">
              <UserRound className="size-12" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <h1 className="break-words text-2xl font-semibold leading-tight sm:text-3xl">{profile.name_zh}</h1>
          {profile.name_original && profile.name_original !== profile.name_zh && (
            <p className="break-words text-base text-muted-foreground">{profile.name_original}</p>
          )}
          {profile.name_variants.length > 0 && (
            <p className="break-words text-sm text-muted-foreground">译名 {profile.name_variants.join("、")}</p>
          )}
        </div>
        {vndbRef ? (
          <Suspense fallback={<CharacterDetails voiceActors={voiceActors} />}>
            <ExtendedCharacterDetails cid={vndbRef.external_id} voiceActors={voiceActors} />
          </Suspense>
        ) : <CharacterDetails voiceActors={voiceActors} />}
        <section className="space-y-2 border-t pt-4">
          <h2 className="font-semibold">所属作品</h2>
          <VndbReferences entries={profile.metadata.works} />
        </section>
        {profile.metadata.description && (
          <section className="space-y-2 border-t pt-4">
            <h2 className="font-semibold">角色简介</h2>
            <p className="whitespace-pre-wrap break-words text-sm leading-7">{profile.metadata.description}</p>
          </section>
        )}
        {refs.length > 0 && (
          <ul aria-label="外部角色资料" className="flex flex-wrap gap-2 border-t pt-4">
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
      </aside>

      <div className="min-w-0 space-y-6">
        <section aria-labelledby="standings-heading" className="space-y-3">
          <h2 id="standings-heading" className="text-xl font-semibold">历届最终排名</h2>
          {placements.length === 0 ? (
            <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">暂无已发布的最终排名。</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {placements.map(placement => {
                const href = resultDestinationHref(placement.page_slug, placement.homepage_group_id);
                const rankStyle = contestRankStyles[placement.rank_from - 1];
                return (
                  <li key={placement.result_id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        {href ? (
                          <Link href={href} className="min-w-0 break-words font-semibold text-primary underline-offset-2 hover:underline">
                            {placement.title}
                          </Link>
                        ) : <span className="min-w-0 break-words font-semibold">{placement.title}</span>}
                        {placement.finish_stage && <span className="min-w-0 break-words text-xs text-muted-foreground">{placement.finish_stage}</span>}
                      </div>
                      {placement.event_date && (
                        <time dateTime={placement.event_date} className="block text-xs text-muted-foreground">{formatDate(placement.event_date)}</time>
                      )}
                    </div>
                    <div className="max-w-[45%] shrink-0 text-right">
                      <div className="whitespace-nowrap font-semibold tabular-nums text-primary">
                        <span className={cn(
                          "inline-block text-lg",
                          rankStyle && "min-w-16 rounded-md border px-2 py-0.5 text-center",
                          rankStyle?.row,
                          rankStyle?.badge,
                        )}>
                          {formatContestOrdinal(placement.rank_from)}
                          {placement.rank_from !== placement.rank_to && ` – ${formatContestOrdinal(placement.rank_to)}`}
                        </span>
                      </div>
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
            <ul className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
              {history.items.map(poll => (
                <li key={poll.id} className="min-w-0">
                  <CharacterContestHistoryCard poll={poll} />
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
      </div>
    </main>
  );
}
