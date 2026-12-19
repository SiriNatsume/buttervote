import { VoteImage } from "@/components/vote-image";
import Link from "next/link";
import { ActivityBreadcrumb } from "@/components/activity-breadcrumb";
import { notFound } from "next/navigation";
import {
  BarChart3,
  CalendarClock,
  ClipboardList,
  Heart,
  ImageIcon,
  Send,
  Trophy,
} from "lucide-react";
import { CandidateCard } from "@/components/candidate-card";
import { loadCandidateCharacterIds, withNominationCharacterIds } from "@/lib/character-links";
import { Countdown } from "@/components/countdown";
import {
  ExistingNominationsList,
  type ExistingNomination,
} from "@/components/existing-nominations-list";
import { MascotEmptyState } from "@/components/mascot";
import { StatusBadge, VoteTypeBadge } from "@/components/contest-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCurrentProfile } from "@/lib/auth";
import { isBothSupportVote } from "@/lib/both-support";
import { getRequestTime } from "@/lib/request-time";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { canParticipateContestGroup } from "@/lib/permissions/user-groups";
import { loadContestResultVisibilityByContest } from "@/lib/result-visibility";
import { applyDueScheduledTransitionsForContest } from "@/lib/scheduled-transitions";
import { createClient } from "@/lib/supabase/server";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { formatDateTime } from "@/lib/time";
import { selectedCandidateIdsFromVotePayload } from "@/lib/vote-payload";
import { contestVoteHref, LOVE_VOTE_SUPPLEMENT_ID } from "@/lib/vote-entry";

export default async function ContestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await applyDueScheduledTransitionsForContest(id, { revalidate: false });
  const supabase = await createClient();
  const [{ data: contest }, { data: candidates }, profile] = await Promise.all([
    supabase
      .from("contests")
      .select(
        "id,title,description,status,vote_type,max_choices,group_id,show_candidate_image,show_candidate_description,show_nominator_info,show_existing_nominations,max_nominations_per_user,candidate_description_max_length,love_vote_enabled,voting_starts_at,voting_ends_at,image_path,archived_at,group:contest_groups(id,name,access_mode,love_vote_quota,love_vote_weight)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("candidates")
      .select("id,name,description,image_path,nominator_display_name,created_at")
      .eq("contest_id", id)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    getCurrentProfile(),
  ]);

  if (!contest || contest.archived_at) {
    notFound();
  }
  const candidateCharacterIdsPromise = loadCandidateCharacterIds((candidates ?? []).map(candidate => candidate.id));

  const group = contest.group;
  const imageUrl = getPublicImageUrl(contest.image_path);
  const voteHref = contestVoteHref(contest.id, contest.group_id);
  const isAdmin = profile?.role === "admin";
  const dataClient = await createServerDataClient();
  const visibilityPromise = loadContestResultVisibilityByContest(
    isAdmin ? dataClient : supabase,
    [contest],
    { includeAdminOverride: isAdmin },
  );
  const existingVotePromise = profile
    ? dataClient
        .from("votes")
        .select("id,payload")
        .eq("contest_id", contest.id)
        .eq("voter_id", profile.id)
        .maybeSingle()
    : { data: null };
  const isRestrictedGroup = group?.access_mode === "restricted";
  const participationPromise = isRestrictedGroup
    ? canParticipateContestGroup({
        contestGroupId: group.id,
        profile,
        group,
      })
    : true;
  const [resultVisibilityByContest, { data: existingVote }, canParticipateGroup] = await Promise.all([
    visibilityPromise, existingVotePromise, participationPromise,
  ]);
  const hasVoted = Boolean(existingVote);
  const resultVisibility = resultVisibilityByContest.get(contest.id);
  const resultsVisible = resultVisibility?.fullResultsVisible === true;
  const resultPageVisible = resultVisibility?.resultPageVisible === true;
  const canUseGroupParticipation = !isRestrictedGroup || canParticipateGroup;
  const noVotingPermission =
    contest.status === "voting" && isRestrictedGroup && !canParticipateGroup;
  const canShowExistingNominations =
    ["nominating", "admin_nominating", "waiting"].includes(contest.status) &&
    (isAdmin || contest.show_existing_nominations === true);
  let existingNominations: ExistingNomination[] = [];
  if (canShowExistingNominations) {
    if (isAdmin) {
      const { data, error } = await dataClient
        .from("nominations")
        .select("id,name,description,status,nominator_display_name,created_at")
        .eq("contest_id", contest.id)
        .neq("status", "draft")
        .order("created_at", { ascending: true });
      if (error) {
        console.error("Failed to load admin contest nominations.", error.message);
      } else {
        existingNominations = data ?? [];
      }
    } else {
      const { data, error } = await supabase.rpc(
        "get_visible_contest_nominations",
        { p_contest_id: contest.id },
      );
      if (error) {
        console.error("Failed to load public contest nominations.", error.message);
      } else {
        existingNominations = data ?? [];
      }
    }
  }
  const referenceNow = await getRequestTime();
  const validVotingDeadline =
    contest.status === "voting" &&
    contest.voting_ends_at &&
    new Date(contest.voting_ends_at).getTime() > referenceNow
      ? contest.voting_ends_at
      : null;
  const hasValidVotingDeadline = Boolean(validVotingDeadline);
  let nominationLimitText: string | null = null;
  let nominationLimitReached = false;

  if (contest.status === "nominating") {
    if (isRestrictedGroup && !canParticipateGroup) {
      nominationLimitText = profile
        ? "你暂时没有参与该活动组提名的权限。"
        : "该活动组仅限指定用户组成员提名，请验证 QQ 邮箱；若资格未更新，请联系管理员同步群成员或使用 QQ Bot 验证。";
      nominationLimitReached = true;
    } else if (!profile) {
      nominationLimitText = "登录后可以提交提名。";
    } else if (isAdmin || contest.max_nominations_per_user === null) {
      nominationLimitText = "该活动不限制提名数量。";
    } else {
      const { count } = await dataClient
        .from("nominations")
        .select("id", { count: "exact", head: true })
        .eq("contest_id", contest.id)
        .eq("submitter_id", profile.id)
        .neq("status", "rejected");
      const remaining = Math.max(
        0,
        contest.max_nominations_per_user - (count ?? 0),
      );
      nominationLimitReached = remaining <= 0;
      nominationLimitText = nominationLimitReached
        ? "你在该活动中的提名数量已达上限。"
        : `你还可以提名 ${remaining} 个。`;
    }
  }

  let canSupplementLoveVote = false;
  const loveVoteFeatureEnabled =
    contest.status === "voting" &&
    hasVoted &&
    Boolean(profile) &&
    Boolean(existingVote) &&
    !isBothSupportVote(existingVote?.payload) &&
    Boolean(group) &&
    canUseGroupParticipation &&
    contest.love_vote_enabled !== false &&
    Number(group?.love_vote_weight) > 1 &&
    Number(group?.love_vote_quota) > 0;

  if (loveVoteFeatureEnabled && profile && group && existingVote) {
    const selectedCandidateIds = selectedCandidateIdsFromVotePayload(
      contest.vote_type,
      existingVote.payload,
    );

    if (selectedCandidateIds.length > 0) {
      const [{ count: usedLoveVotes }, { data: existingLoveRows }] =
        await Promise.all([
          dataClient
            .from("love_vote_allocations")
            .select("id", { count: "exact", head: true })
            .eq("group_id", group.id)
            .eq("voter_id", profile.id),
          dataClient
            .from("love_vote_allocations")
            .select("candidate_id")
            .eq("vote_id", existingVote.id),
        ]);
      const remainingLoveVotes = Math.max(
        0,
        Number(group.love_vote_quota) - (usedLoveVotes ?? 0),
      );
      const activeCandidateIds = new Set(
        (candidates ?? []).map((candidate) => candidate.id),
      );
      const alreadyLoveCandidateIds = new Set(
        (existingLoveRows ?? []).map((row) => row.candidate_id),
      );

      canSupplementLoveVote =
        remainingLoveVotes > 0 &&
        selectedCandidateIds.some(
          (candidateId) =>
            activeCandidateIds.has(candidateId) &&
            !alreadyLoveCandidateIds.has(candidateId),
        );
    }
  }

  const cta =
    contest.status === "nominating" &&
    !nominationLimitReached &&
    canUseGroupParticipation
      ? {
          href: `/contests/${contest.id}/nominate`,
          label: "提交提名",
          icon: Send,
        }
        : contest.status === "admin_nominating" &&
            isAdmin &&
            canUseGroupParticipation
          ? {
              href: `/contests/${contest.id}/nominate`,
              label: "管理员提名",
              icon: Send,
            }
        : contest.status === "voting" && !hasVoted && canUseGroupParticipation
          ? {
              href: voteHref,
              label: "去投票",
              icon: BarChart3,
            }
          : contest.status === "voting"
            ? null
          : resultPageVisible
            ? {
                href: `/contests/${contest.id}/results`,
                label: resultVisibility?.callingProgressVisible
                  ? "观看唱票"
                  : "查看结果",
                icon: Trophy,
              }
            : null;

  const CtaIcon = cta?.icon;
  const [candidateCharacterIds, linkedNominations] = await Promise.all([
    candidateCharacterIdsPromise, withNominationCharacterIds(existingNominations),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <ActivityBreadcrumb group={group} contest={contest} />
      <div className="mb-8 overflow-hidden rounded-2xl border border-[#EED8AA]/70 bg-[#FFFCF4]/90 shadow-sm">
        <div className="aspect-video bg-muted">
          {imageUrl ? (
              <VoteImage
                src={imageUrl}
              alt={`${contest.title} 封面`}
                className="size-full object-cover"
              />
          ) : (
            <div className="butter-placeholder flex size-full items-center justify-center">
              <ImageIcon className="size-10" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="p-8">
          <div className="mb-4 flex flex-wrap gap-2">
            <StatusBadge status={contest.status} />
            <VoteTypeBadge voteType={contest.vote_type} />
            {group ? (
              <Badge variant="secondary">
                <Link href={`/groups/${group.id}`}>{group.name}</Link>
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <h1 className="text-3xl font-semibold tracking-normal">
                {contest.title}
              </h1>
              <p className="mt-4 max-w-3xl leading-7 text-muted-foreground">
                {contest.description || "暂无简介。"}
              </p>
              <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                {nominationLimitText ? <p>{nominationLimitText}</p> : null}
                {contest.status === "waiting" ? (
                  contest.voting_starts_at ? (
                    <p className="flex flex-wrap items-center gap-2">
                      <CalendarClock className="size-4" />
                      投票将于 {formatDateTime(contest.voting_starts_at)} 开始，
                      <Countdown
                        targetTime={contest.voting_starts_at}
                        prefix="距离投票开始还有 "
                        expiredText="投票开始时间已到，正在更新状态..."
                        refreshOnExpire
                      />
                    </p>
                  ) : (
                    <p>投票即将开始。</p>
                  )
                ) : null}
                {validVotingDeadline ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <CalendarClock className="size-4" />
                    投票截止时间：{formatDateTime(validVotingDeadline)}，
                    <Countdown
                      targetTime={validVotingDeadline}
                      prefix="距离投票结束还有 "
                      expiredText="投票结束时间已到，正在更新状态..."
                      refreshOnExpire
                    />
                  </p>
                ) : null}
                {contest.status === "voting" && resultsVisible ? (
                  <p>
                    实时票数已公开，可以
                    <Link
                      href={`/contests/${contest.id}/results`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      查看实时结果
                    </Link>
                    。
                  </p>
                ) : null}
                {contest.status === "voting" && hasVoted ? (
                  <p>你已经参与过该活动投票。</p>
                ) : null}
                {noVotingPermission ? (
                  <p>你暂时没有参与该活动组投票的权限。</p>
                ) : null}
                {contest.status === "voting" && !hasValidVotingDeadline ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <CalendarClock className="size-4" />
                    当前未设置投票截止时间
                  </p>
                ) : null}
                {contest.status === "closed" && !resultPageVisible ? (
                  <p>当前活动结果暂未公开。</p>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              {contest.status === "voting" && hasVoted ? (
                <Button size="lg" disabled>
                  已投票
                </Button>
              ) : null}
              {canSupplementLoveVote ? (
                <Button asChild size="lg" variant="loveParticipation">
                  <Link href={`${voteHref}#${LOVE_VOTE_SUPPLEMENT_ID}`}>
                    <Heart className="size-4 fill-current" />
                    补投真爱票
                  </Link>
                </Button>
              ) : null}
              {cta && CtaIcon ? (
                <Button asChild size="lg" variant={cta.href.endsWith("/nominate") ? "nomination" : cta.href.endsWith("/results") ? "view" : "participation"}>
                  <Link href={cta.href}>
                    <CtaIcon className="size-4" />
                    {cta.label}
                  </Link>
                </Button>
              ) : null}
              <Button asChild size="lg" variant="view">
                <Link href={`/contests/${contest.id}/my-nominations`}>
                  <ClipboardList className="size-4" />
                  我的提名
                </Link>
              </Button>
              {contest.status === "voting" &&
              resultsVisible &&
              (hasVoted || isAdmin) ? (
                <Button asChild size="lg" variant="view">
                  <Link href={`/contests/${contest.id}/results`}>
                    <Trophy className="size-4" />
                    {isAdmin && !hasVoted ? "预览票数" : "查看结果"}
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {canShowExistingNominations ? (
        <div className="mb-8">
          <ExistingNominationsList
            nominations={linkedNominations}
            showNominatorInfo={contest.show_nominator_info !== false}
            defaultOpen={false}
          />
        </div>
      ) : null}

      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-xl font-semibold">候选项</h2>
        <span className="text-sm text-muted-foreground">
          {(candidates ?? []).length}
        </span>
      </div>

      {candidates && candidates.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {candidates.map((candidate) => (
            <CandidateCard
              key={candidate.id}
              candidate={{ ...candidate, characterId: candidateCharacterIds.get(candidate.id) ?? null }}
              showImage={contest.show_candidate_image}
              showDescription={contest.show_candidate_description}
              showNominatorInfo={contest.show_nominator_info}
            />
          ))}
        </div>
      ) : (
        <MascotEmptyState kind="emptyCandidates" title="当前活动暂无候选项">
          请在提名或后台添加候选项后再投票。
        </MascotEmptyState>
      )}
    </div>
  );
}
