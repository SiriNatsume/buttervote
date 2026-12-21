import { withCandidateDisplayWorks } from "@/lib/character-links";
import { VoteImage } from "@/components/vote-image";
import Link from "next/link";
import { ActivityBreadcrumb } from "@/components/activity-breadcrumb";
import { notFound } from "next/navigation";
import { ImageIcon } from "lucide-react";
import { GroupAccessDeniedPanel } from "@/components/group-access-denied-panel";
import { MascotEmptyState } from "@/components/mascot";
import { GroupVoteForm } from "@/components/group-vote-form";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { canParticipateContestGroup } from "@/lib/permissions/user-groups";
import { loadContestResultVisibilityByContest } from "@/lib/result-visibility";
import { applyScheduledTransitions } from "@/lib/scheduled-transitions";
import { createClient } from "@/lib/supabase/server";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { selectedCandidateIdsFromVotePayload } from "@/lib/vote-payload";
import { isBothSupportVote } from "@/lib/both-support";
import { loadVisibleContestTallies } from "@/lib/visible-result-tallies";
import { visibleTallyScore } from "@/lib/visible-tally-score";

export default async function GroupVotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser(`/groups/${id}/vote`);
  await applyScheduledTransitions({ revalidate: false });
  const [supabase, dataClient] = await Promise.all([
    createClient(),
    createServerDataClient(),
  ]);
  const [{ data: group }, { data: contests }] = await Promise.all([
    supabase
      .from("contest_groups")
      .select("id,name,description,cover_image_path,love_vote_quota,love_vote_weight,access_mode")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("contests")
      .select(
        "id,title,status,vote_type,max_choices,require_exact_choices,show_candidate_image,show_candidate_description,show_nominator_info,love_vote_enabled,both_support_enabled,created_at",
      )
      .eq("group_id", id)
      .is("archived_at", null)
      .eq("status", "voting")
      .order("updated_at", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (!group) {
    notFound();
  }

  const canParticipate = await canParticipateContestGroup({
    contestGroupId: group.id,
    profile: user,
    group,
  });

  if (!canParticipate) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <ActivityBreadcrumb group={group} current="本轮投票" />
        <GroupAccessDeniedPanel backHref={`/groups/${group.id}`} />
      </div>
    );
  }

  const contestIds = (contests ?? []).map((contest) => contest.id);
  const visibilityPromise = loadContestResultVisibilityByContest(
    user.role === "admin" ? dataClient : supabase,
    contests ?? [],
    { includeAdminOverride: user.role === "admin" },
  );
  const [
    { data: rawCandidates },
    { data: existingVotes },
    { data: existingLoveRows },
    { count: usedLoveVotes },
  ] =
    contestIds.length > 0
      ? await Promise.all([
          (user.role === "admin" ? dataClient : supabase)
            .from("candidates")
            .select("id,contest_id,name,description,image_path,nominator_display_name,is_active,created_at")
            .in("contest_id", contestIds)
            .eq("is_active", true)
            .order("created_at", { ascending: true }),
          dataClient
            .from("votes")
            .select("id,contest_id,payload")
            .eq("voter_id", user.id)
            .in("contest_id", contestIds),
          dataClient
            .from("love_vote_allocations")
            .select("contest_id,vote_id,candidate_id")
            .eq("group_id", id)
            .eq("voter_id", user.id)
            .in("contest_id", contestIds),
          dataClient
            .from("love_vote_allocations")
            .select("id", { count: "exact", head: true })
            .eq("group_id", id)
            .eq("voter_id", user.id),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { count: 0 }];

  const candidates = await withCandidateDisplayWorks(rawCandidates ?? []);
  const candidatesByContest = new Map(
    contestIds.map((contestId) => [
      contestId,
      (candidates ?? []).filter((candidate) => candidate.contest_id === contestId),
    ]),
  );
  const voteByContest = new Map(
    (existingVotes ?? []).map((vote) => [vote.contest_id, vote]),
  );
  const loveCandidateIdsByVote = new Map<string, string[]>();

  for (const loveRow of existingLoveRows ?? []) {
    const current = loveCandidateIdsByVote.get(loveRow.vote_id) ?? [];
    current.push(loveRow.candidate_id);
    loveCandidateIdsByVote.set(loveRow.vote_id, current);
  }

  const contestsWithCandidates = (contests ?? []).map((contest) => {
    const existingVote = voteByContest.get(contest.id);
    return {
      ...contest,
      candidates: candidatesByContest.get(contest.id) ?? [],
      existingVoteId: existingVote?.id ?? null,
      isBothSupport: existingVote ? isBothSupportVote(existingVote.payload) : false,
      selectedCandidateIds: existingVote
        ? selectedCandidateIdsFromVotePayload(contest.vote_type, existingVote.payload)
        : [],
      alreadyLoveCandidateIds: existingVote
        ? loveCandidateIdsByVote.get(existingVote.id) ?? []
        : [],
    };
  });
  const resultVisibilityByContest = await visibilityPromise;
  const liveResultContestIds = contestsWithCandidates
    .filter(
      (contest) =>
        resultVisibilityByContest.get(contest.id)?.fullResultsVisible === true,
    )
    .map((contest) => contest.id);
  let realtimeScoresByContestId:
    | Record<string, Record<string, number>>
    | undefined;

  if (liveResultContestIds.length > 0) {
    const resultData = await loadVisibleContestTallies(
      user.role === "admin" ? dataClient : supabase,
      liveResultContestIds,
      { includeAdminOverride: user.role === "admin" },
    );

    if (resultData.error) {
      console.error(
        "Failed to load live group vote scores.",
        resultData.error.message,
      );
    } else {
      const talliesByCandidate = new Map(resultData.tallies.map((tally) => [tally.candidate_id, tally]));
      realtimeScoresByContestId = Object.fromEntries(
        contestsWithCandidates
          .filter((contest) => liveResultContestIds.includes(contest.id)
            && contest.candidates.every((candidate) => talliesByCandidate.has(candidate.id)))
          .map((contest) => {
            return [
              contest.id,
              Object.fromEntries(
                contest.candidates.map((candidate) => [candidate.id, visibleTallyScore(
                  talliesByCandidate.get(candidate.id)!, false, Number(group.love_vote_weight),
                )]),
              ),
            ];
          }),
      );
    }
  }

  const coverUrl = getPublicImageUrl(group.cover_image_path);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <ActivityBreadcrumb group={group} current="本轮投票" />
      <div className="mb-8 space-y-5">
        <div className="aspect-video overflow-hidden rounded-2xl border border-[#EED8AA]/70 bg-muted shadow-sm">
          {coverUrl ? (
            <VoteImage
              src={coverUrl}
              alt={`${group.name} 头图`}
              className="size-full object-cover"
            />
          ) : (
            <div className="butter-placeholder flex size-full items-center justify-center">
              <ImageIcon className="size-10" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-3xl font-semibold tracking-normal">
              组内投票：{group.name}
            </h1>
            <p className="mt-3 text-muted-foreground">
              {group.description || "在这一页完成活动组内所有开放投票。"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              真爱票额度 {group.love_vote_quota} 张，权重 x{group.love_vote_weight}
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/groups/${group.id}`}>返回活动组</Link>
          </Button>
        </div>
      </div>

      {contestsWithCandidates.length > 0 ? (
        <GroupVoteForm
          group={group}
          contests={contestsWithCandidates}
          usedLoveVotes={usedLoveVotes ?? 0}
          realtimeScoresByContestId={realtimeScoresByContestId}
        />
      ) : (
        <MascotEmptyState kind="emptyContests" title="当前活动组暂无可投票活动">
          请返回活动组查看提名或结果阶段。
        </MascotEmptyState>
      )}
    </div>
  );
}
