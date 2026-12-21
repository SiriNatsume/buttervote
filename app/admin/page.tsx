import Link from "next/link";
import { ContactRound, FileText, FolderKanban, Home, Images, Menu, Paperclip, Trophy, UsersRound } from "lucide-react";
import {
  AdminContestsGroupedList,
  type AdminContestItem,
  type AdminGroupItem,
} from "@/components/admin-contests-grouped-list";
import { ContestForm } from "@/components/contest-form";
import { NominationReviewTable } from "@/components/nomination-review-table";
import { loadContestCharacterPolicies } from "@/lib/contest-character-policy";
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { applyScheduledTransitions } from "@/lib/scheduled-transitions";
import { createServerDataClient } from "@/lib/supabase/server-data";
import type { ContestStatus, VoteType } from "@/lib/types";
import { decodeReviewCursor, encodeReviewCursor, reviewCursorFilter, REVIEW_PAGE_SIZE, type ReviewCursor } from "@/lib/review-pagination";
// import { createRequiredServiceClient } from "@/lib/supabase/service";


export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reviewAfter?: string; reviewBefore?: string }>;
}) {
  await requireAdmin();
  const query = await searchParams;
  await applyScheduledTransitions({ revalidate: false });
  const supabase = await createServerDataClient();
  let cursor = query.reviewAfter && query.reviewBefore ? null
    : decodeReviewCursor(query.reviewBefore ?? query.reviewAfter);
  let backwards = Boolean(cursor && query.reviewBefore);
  const loadReviewRows = (position: ReviewCursor | null, reverse: boolean) => {
    let request = supabase.from("nominations").select(
      "id,contest_id,submitter_id,name,description,status,image_path,image_width,image_height,image_size,nominator_display_name,nominator_note,rejection_reason,rejected_at,created_at,updated_at,selected_character_id,proposed_character,contests!inner(title,archived_at)",
    ).eq("status", "pending").is("contests.archived_at", null);
    if (position) {
      request = (reverse ? request.lte("created_at", position.created_at) : request.gte("created_at", position.created_at))
        .or(reviewCursorFilter(position, reverse));
    }
    return request.order("created_at", { ascending: !reverse })
      .order("id", { ascending: !reverse }).limit(REVIEW_PAGE_SIZE + 1);
  };
  const [{ data: contests }, reviewResult, { data: groups }, pendingResult] =
    await Promise.all([
      supabase
        .from("contests")
        .select("id,title,description,status,vote_type,max_choices,image_path,group_id,created_at")
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
      loadReviewRows(cursor, backwards),
      supabase
        .from("contest_groups")
        .select("id,name")
        .order("created_at", { ascending: false }),
      supabase.from("nominations").select("id,contests!inner(id)", { count: "exact", head: true })
        .eq("status", "pending").is("contests.archived_at", null),
    ]);
  const totalPendingCount = pendingResult.count;
  if (reviewResult.error || pendingResult.error || totalPendingCount === null) throw new Error("无法读取待审核提名，请重试。");
  let reviewRows = reviewResult.data ?? [];
  if (cursor && reviewRows.length === 0) {
    // Another admin may have finished this part of the queue. Resume at the
    // oldest remaining item without relying on the cursor row still existing.
    const firstPage = await loadReviewRows(null, false);
    if (firstPage.error) throw new Error("无法读取待审核提名，请重试。");
    reviewRows = firstPage.data ?? [];
    cursor = null;
    backwards = false;
  }
  const hasMore = reviewRows.length > REVIEW_PAGE_SIZE;
  const nominations = reviewRows.slice(0, REVIEW_PAGE_SIZE);
  if (backwards) nominations.reverse();
  const hasPrevious = Boolean(cursor) && (!backwards || hasMore);
  const hasNext = backwards ? Boolean(cursor) : hasMore;
  const firstNomination = nominations[0];
  const lastNomination = nominations[nominations.length - 1];
  const previousReviewHref = hasPrevious && firstNomination
    ? `/admin?reviewBefore=${encodeReviewCursor(firstNomination)}#pending-nominations` : null;
  const nextReviewHref = hasNext && lastNomination
    ? `/admin?reviewAfter=${encodeReviewCursor(lastNomination)}#pending-nominations` : null;

  const contestItems: AdminContestItem[] = (contests ?? []).map((contest) => ({
    id: contest.id,
    title: contest.title,
    description: contest.description,
    status: contest.status as ContestStatus,
    vote_type: contest.vote_type as VoteType,
    max_choices: contest.max_choices,
    image_path: contest.image_path,
    group_id: contest.group_id,
    created_at: contest.created_at,
  }));
  const groupItems: AdminGroupItem[] = (groups ?? []).map((group) => ({
    id: group.id,
    name: group.name,
  }));
  const submitterIds = [
    ...new Set(
      (nominations ?? [])
        .map((nomination) => nomination.submitter_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const { data: nominationProfiles } =
    submitterIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id,display_name,email,qq_nickname,qq_user_id,login_provider")
          .in("id", submitterIds)
      : { data: [] };
  const profileById = new Map(
    (nominationProfiles ?? []).map((profile) => [profile.id, profile]),
  );
  const characterPolicies = await loadContestCharacterPolicies(nominations.map(nomination => nomination.contest_id));
  const nominationsWithProfiles = (nominations ?? [])
    .filter((nomination) => {
      const contest = nomination.contests as { archived_at?: string | null } | null;
      return !contest?.archived_at;
    })
    .map((nomination) => ({
      ...nomination,
      characterPolicy: characterPolicies.get(nomination.contest_id) ?? "optional",
      profiles: nomination.submitter_id
        ? profileById.get(nomination.submitter_id) ?? null
        : null,
    }));

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-normal">管理后台</h1>
          <p className="mt-3 text-muted-foreground">
            管理活动、活动组、提名审核和首页展示。
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <Button asChild variant="outline">
            <Link href="/admin/groups">
              <FolderKanban className="size-4" />
              活动组
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/user-groups">
              <UsersRound className="size-4" />
              用户组
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/tournaments">
              <Trophy className="size-4" />
              赛制工具
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/results">最终排名</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/characters">
              <ContactRound className="size-4" />
              角色档案
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/homepage">
              <Home className="size-4" />
              首页
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/navigation"><Menu className="size-4" />导航管理</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/hall-of-fame">
              <Images className="size-4" />
              冠军殿堂
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/history">历届赛事总览</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/pages">
              <FileText className="size-4" />
              页面
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/assets">
              <Paperclip className="size-4" />
              附件
            </Link>
          </Button>
          <ContestForm groups={groups ?? []} triggerClassName="col-span-2 w-full sm:col-span-1 sm:w-auto" />
        </div>
      </div>

      {query.error ? (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {query.error}
        </div>
      ) : null}

      <Card className="mb-8">
        <CardHeader>
          <CardTitle>活动</CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6">
          <AdminContestsGroupedList
            contests={contestItems}
            groups={groupItems}
          />
        </CardContent>
      </Card>

      <Card id="pending-nominations" className="scroll-mt-24">
        <CardHeader>
          <CardTitle>待审核提名</CardTitle>
        </CardHeader>
        <CardContent>
          <NominationReviewTable
            key={`${backwards ? "before" : "after"}:${cursor ? encodeReviewCursor(cursor) : "first"}`}
            nominations={nominationsWithProfiles}
          />
          <TablePagination
            label="待审核提名分页"
            totalCount={totalPendingCount}
            itemCount={nominationsWithProfiles.length}
            previousHref={previousReviewHref}
            nextHref={nextReviewHref}
          />
        </CardContent>
      </Card>
    </div>
  );
}
