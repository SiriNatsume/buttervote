import { candidateDisplayName } from "@/lib/character-names";
import { VoteImage } from "@/components/vote-image";
import Link from "next/link";
import { ActivityBreadcrumb } from "@/components/activity-breadcrumb";
import { notFound } from "next/navigation";
import { ImageIcon } from "lucide-react";
import {
  ContestCallingAutoRefresh,
  type ContestCallingRefreshWatch,
} from "@/components/contest-calling-auto-refresh";
import { Button } from "@/components/ui/button";
import {
  GroupResultSummaryList,
  type GroupContestResultSummary,
} from "@/components/group-result-summary-list";
import { getContestCallingPhaseProgress } from "@/lib/contest-calling";
import { getCurrentProfile } from "@/lib/auth";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { loadContestResultVisibilityByContest } from "@/lib/result-visibility";
import { applyScheduledTransitions } from "@/lib/scheduled-transitions";
import { createClient } from "@/lib/supabase/server";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { tallyResultsFromAggregates } from "@/lib/aggregate-tallies";
import { loadVisibleContestTallies, type VisibleContestTallyRow } from "@/lib/visible-result-tallies";
import { loadResultCandidates } from "@/lib/result-candidates";
import { loadCandidateCharacterLinks } from "@/lib/character-links";
import type { Candidate, ContestCallingSession } from "@/lib/types";

type ResultCandidate = Pick<
  Candidate,
  "id" | "contest_id" | "name" | "description" | "image_path" | "nominator_display_name" | "is_active"
>;

export default async function GroupResultsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await applyScheduledTransitions({ revalidate: false });
  const supabase = await createClient();
  const [profile, dataClient] = await Promise.all([
    getCurrentProfile(),
    createServerDataClient(),
  ]);
  const [{ data: group }, { data: contests }] = await Promise.all([
    supabase
      .from("contest_groups")
      .select("id,name,description,cover_image_path,love_vote_weight")
      .eq("id", id)
      .maybeSingle(),
    dataClient
      .from("contests")
      .select(
        "id,title,description,status,vote_type,group_id,created_at,updated_at",
      )
      .eq("group_id", id)
      .is("archived_at", null)
      .neq("status", "draft")
      .order("updated_at", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (!group) {
    notFound();
  }

  const isAdmin = profile?.role === "admin";
  const contestIds = (contests ?? []).map((contest) => contest.id);
  const resultVisibilityByContest =
    await loadContestResultVisibilityByContest(
      isAdmin ? dataClient : supabase,
      contests ?? [],
      { includeAdminOverride: isAdmin },
    );
  const sessionClient = isAdmin ? dataClient : supabase;
  let callingSessionQuery = sessionClient
    .from("contest_calling_sessions")
    .select(
      "id,contest_id,status,current_step,total_steps,play_mode,auto_interval_seconds,seed,metadata,created_by,started_at,completed_at,archived_at,created_at,updated_at",
    )
    .is("archived_at", null);

  if (contestIds.length > 0) {
    callingSessionQuery = callingSessionQuery.in("contest_id", contestIds);
  }

  if (!isAdmin) {
    callingSessionQuery = callingSessionQuery.in("status", [
      "draft",
      "active",
      "paused",
      "completed",
    ]);
  }

  const { data: callingSessionRows } =
    contestIds.length > 0
      ? await callingSessionQuery.order("created_at", { ascending: false })
      : { data: [] };
  const callingSessionByContest = new Map<string, ContestCallingSession>();

  for (const session of (callingSessionRows ?? []) as ContestCallingSession[]) {
    if (!callingSessionByContest.has(session.contest_id)) {
      callingSessionByContest.set(session.contest_id, session);
    }
  }
  const callingPhaseProgressByContest = new Map(
    Array.from(callingSessionByContest.values()).flatMap((session) => {
      const progress = getContestCallingPhaseProgress(
        session.metadata,
        Math.max(0, Number(session.current_step) || 0),
      );
      return progress ? [[session.contest_id, progress] as const] : [];
    }),
  );

  const visibleContests = (contests ?? []).filter(
    (contest) =>
      resultVisibilityByContest.get(contest.id)?.resultPageVisible === true,
  );
  const fullResultVisibleContestIds = visibleContests
    .filter(
      (contest) =>
        resultVisibilityByContest.get(contest.id)?.fullResultsVisible === true,
    )
    .map((contest) => contest.id);
  const callingAutoRefreshWatches: ContestCallingRefreshWatch[] = !isAdmin
    ? visibleContests.flatMap((contest) => {
        const session = callingSessionByContest.get(contest.id);
        if (
          !session ||
          (session.status !== "draft" &&
            session.status !== "active" &&
            session.status !== "paused")
        ) {
          return [];
        }
        return [
          {
            contestId: contest.id,
            sessionId: session.id,
            status: session.status,
            currentStep: Math.max(0, Number(session.current_step) || 0),
            totalSteps: Math.max(0, Number(session.total_steps) || 0),
            updatedAt: session.updated_at ?? null,
          },
        ];
      })
    : [];
  const candidateClient = isAdmin ? dataClient : supabase;
  const talliesPromise = loadVisibleContestTallies(
    isAdmin ? dataClient : supabase, fullResultVisibleContestIds,
    {
      includeAdminOverride: isAdmin,
      publishedContestIds: visibleContests.filter((contest) => contest.status === "published").map((contest) => contest.id),
    },
  );
  const { data: candidateRows } = await loadResultCandidates(candidateClient, fullResultVisibleContestIds, {
    includeInactive: isAdmin,
    publishedContestIds: visibleContests.filter((contest) => contest.status === "published").map((contest) => contest.id),
  });
  const candidates = isAdmin
    ? candidateRows ?? []
    : (candidateRows ?? []).filter((candidate) => candidate.is_active !== false);
  const candidatesByContest = new Map<string, ResultCandidate[]>();

  for (const candidate of candidates) {
    const current = candidatesByContest.get(candidate.contest_id) ?? [];
    current.push(candidate);
    candidatesByContest.set(candidate.contest_id, current);
  }

  const talliesByContest = new Map<string, VisibleContestTallyRow[]>();
  const [resultData, characterLinks] = await Promise.all([talliesPromise, loadCandidateCharacterLinks(candidates.map(candidate => candidate.id))]);
  if (resultData.error) throw new Error("无法读取活动组结果，请稍后重试。");
  for (const tally of resultData.tallies) {
    const current = talliesByContest.get(tally.contest_id) ?? [];
    current.push(tally);
    talliesByContest.set(tally.contest_id, current);
  }

  const summaries: GroupContestResultSummary[] = visibleContests
    .map((contest) => {
      const callingSession = callingSessionByContest.get(contest.id) ?? null;
      const resultVisibility = resultVisibilityByContest.get(contest.id);
      const callingInProgress =
        resultVisibility?.callingProgressVisible === true;
      const callingPhaseProgress = callingSession
        ? (callingPhaseProgressByContest.get(contest.id) ?? null)
        : null;
      const fullResultsVisible =
        resultVisibility?.fullResultsVisible === true;
      const results = fullResultsVisible ? tallyResultsFromAggregates({
        candidates: candidatesByContest.get(contest.id) ?? [],
        tallies: talliesByContest.get(contest.id) ?? [],
        loveVoteWeight: Number(group.love_vote_weight),
        showWeightedLoveScore: resultVisibility?.showWeightedLoveScore === true,
      }) : [];
      const resultPublishedAt = contest.updated_at ?? contest.created_at ?? null;

      return {
        contest: {
          id: contest.id,
          title: contest.title,
          description: contest.description,
          status: contest.status,
          vote_type: contest.vote_type,
          resultPublishedAt,
        },
        topResults: callingInProgress ? [] : results.slice(0, 4).map(result => ({ ...result, name: candidateDisplayName(result.name, characterLinks.get(result.candidateId)), characterId: characterLinks.get(result.candidateId)?.characterId ?? null })),
        calling: callingSession
          ? {
              status: callingSession.status,
              currentStep: callingSession.current_step,
              totalSteps: callingSession.total_steps,
              phase: callingPhaseProgress?.phase ?? null,
              phaseStep: callingPhaseProgress?.phaseStep ?? null,
              phaseTotal: callingPhaseProgress?.phaseTotal ?? null,
            }
          : null,
      };
    })
    .sort((a, b) => {
      const left = a.contest.resultPublishedAt
        ? Date.parse(a.contest.resultPublishedAt)
        : 0;
      const right = b.contest.resultPublishedAt
        ? Date.parse(b.contest.resultPublishedAt)
        : 0;

      return right - left;
    });
  const coverUrl = getPublicImageUrl(group.cover_image_path);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <ActivityBreadcrumb group={group} current="赛程结果" />
      <ContestCallingAutoRefresh watches={callingAutoRefreshWatches} />
      <div className="mb-8 overflow-hidden rounded-2xl border border-[#EED8AA]/70 bg-[#FFFCF4]/90 shadow-sm">
        <div className="aspect-video bg-muted">
          {coverUrl ? (
            <VoteImage
              src={coverUrl}
              alt={`${group.name} 封面`}
              className="size-full object-cover"
            />
          ) : (
            <div className="butter-placeholder flex size-full items-center justify-center">
              <ImageIcon className="size-10" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="flex flex-col justify-between gap-5 p-8 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-3xl font-semibold tracking-normal">
              查询组内结果：{group.name}
            </h1>
            <p className="mt-4 max-w-3xl leading-7 text-muted-foreground">
              {group.description || "暂无简介。"}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/groups/${group.id}`}>返回活动组</Link>
          </Button>
        </div>
      </div>

      <GroupResultSummaryList summaries={summaries} />

    </div>
  );
}
