import { candidateDisplayName } from "@/lib/character-names";
import "server-only";

import { tallyResultsFromAggregates } from "@/lib/aggregate-tallies";
import { loadCandidateCharacterLinks } from "@/lib/character-links";
import { resolveDuelWinnerCandidateId } from "@/lib/character-history-winner";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { loadResultCandidates } from "@/lib/result-candidates";
import { loadContestResultVisibilityByContest } from "@/lib/result-visibility";
import { createPublicClient } from "@/lib/supabase/public";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchAllRows, fetchRowsByIds } from "@/lib/supabase-pagination";
import { loadVisibleContestTallies } from "@/lib/visible-result-tallies";
import { contestVoteHref } from "@/lib/vote-entry";
import type { Candidate, Contest } from "@/lib/types";
import type { TournamentMatchTooltipData, TournamentMatchTooltipParticipant } from "@/components/tournament-match-tooltip";

const CONTESTS_PER_PAGE = 20;

type HistoryContest = Pick<Contest,
  "id" | "title" | "group_id" | "status" | "created_at" | "voting_starts_at" | "voting_ends_at"
>;
type HistoryCandidate = Pick<Candidate, "id" | "contest_id">;

type ContestHistoryLink = {
  id: string;
  title: string;
  date: string;
};
export type ContestHistoryItem = ContestHistoryLink & {
  candidates: { id: string; name: string; score: number; rank: number }[];
  opponent: { name: string; score: number; characterId: string | null } | null;
  participantCount: number;
  tooltip: TournamentMatchTooltipData;
};

function contestDate(contest: HistoryContest) {
  const ended = contest.status === "closed" || contest.status === "published";
  return (ended ? contest.voting_ends_at : null) ?? contest.voting_starts_at ?? contest.created_at;
}

function byContest<T extends { contest_id: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const current = grouped.get(row.contest_id) ?? [];
    current.push(row);
    grouped.set(row.contest_id, current);
  }
  return grouped;
}

export async function loadPublicCharacterPlacements(characterId: string) {
  const db = createPublicClient();
  const { data, error } = await fetchAllRows(() => db.rpc("get_public_character_placements", {
    p_character_id: characterId,
  }, { count: "exact" }).order("event_date", { ascending: false, nullsFirst: false })
    .order("title", { ascending: false }).order("result_id"));
  if (error) throw new Error("读取角色最终排名失败。", { cause: error });
  return data;
}

async function findCharacterEntryIds(characterId: string) {
  const db = createRequiredServiceClient();
  const { data, error } = await fetchAllRows(() => db.from("tournament_entries")
    .select("id", { count: "exact" }).eq("character_id", characterId).order("id"));
  if (error) throw new Error("读取角色参赛关联失败。", { cause: error });
  return data.map(entry => entry.id);
}

export async function loadPublicCharacterContestHistory(characterId: string, requestedPage: number) {
  // Candidate RLS also verifies inherited Candidate ancestry. Keep the
  // client anonymous even if the visitor has an administrator session.
  const db = createPublicClient();
  const [direct, linked] = await Promise.all([
    fetchAllRows<HistoryCandidate>(() => db.from("candidates")
      .select("id,contest_id", { count: "exact" })
      .eq("direct_character_id", characterId)
      .eq("is_active", true)
      .order("id")),
    findCharacterEntryIds(characterId).then(ids => fetchRowsByIds<HistoryCandidate>(ids, batch => db
      .from("candidates")
      .select("id,contest_id", { count: "exact" })
      .in("tournament_entry_id", batch)
      .eq("is_active", true)
      .order("id"))),
  ]);
  if (direct.error || linked.error) throw new Error("读取角色参赛记录失败。", { cause: direct.error ?? linked.error });

  return loadContestHistory(db, [...(direct.data ?? []), ...(linked.data ?? [])], requestedPage);
}

export async function loadPublicTournamentEntryContestHistory(entryId: string, tournamentId: string) {
  const db = createPublicClient();
  const linked = await fetchAllRows<HistoryCandidate>(() => db.from("candidates")
    .select("id,contest_id", { count: "exact" }).eq("tournament_entry_id", entryId)
    .eq("is_active", true).order("id"));
  if (linked.error) throw new Error("读取本届参赛记录失败。", { cause: linked.error });
  const history = await loadContestHistory(db, linked.data ?? [], 1, true);
  const stages = await fetchRowsByIds(history.items.map(item => item.id), ids => createRequiredServiceClient()
    .from("tournament_stages").select("contest_id,kind,sequence,metadata", { count: "exact" })
    .eq("tournament_id", tournamentId).in("contest_id", ids).order("id"));
  if (stages.error) throw new Error("读取本届比赛阶段失败。", { cause: stages.error });
  const byContestId = new Map(stages.data.map(stage => [stage.contest_id, stage]));
  return history.items.map(item => ({ ...item, stage: byContestId.get(item.id) }))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)
      || (b.stage?.sequence ?? 0) - (a.stage?.sequence ?? 0) || a.id.localeCompare(b.id));
}

async function loadContestHistory(db: ReturnType<typeof createPublicClient>, targets: HistoryCandidate[], requestedPage: number, allSettled = false) {
  const targetsByContest = byContest(targets);
  const contestIds = [...targetsByContest.keys()];
  const [{ data: contests, error: contestError }, visibility] = await Promise.all([
    fetchRowsByIds<HistoryContest>(contestIds, ids => db.from("contests")
      .select("id,title,group_id,status,created_at,voting_starts_at,voting_ends_at", { count: "exact" })
      .in("id", ids).is("archived_at", null).order("id")),
    loadContestResultVisibilityByContest(db, contestIds.map(id => ({ id })), { includeAdminOverride: false }),
  ]);
  if (contestError) throw new Error("读取投票履历失败。", { cause: contestError });

  const chronological = contests.sort((a, b) =>
    Date.parse(contestDate(b)) - Date.parse(contestDate(a)) || a.id.localeCompare(b.id),
  );
  const publicResults = chronological.filter(contest => visibility.get(contest.id)?.fullResultsVisible
    && (!allSettled || contest.status === "closed" || contest.status === "published"));
  const totalCount = publicResults.length;
  const pageSize = allSettled ? Math.max(1, totalCount) : CONTESTS_PER_PAGE;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.max(1, Math.min(requestedPage, totalPages));
  const start = (page - 1) * pageSize;
  const fullContests = publicResults.slice(start, start + pageSize);
  const callingContests = !allSettled && page === 1 ? chronological.filter(contest => {
    const status = visibility.get(contest.id);
    return status?.resultPageVisible && status.callingProgressVisible;
  }) : [];
  const fullIds = fullContests.map(contest => contest.id);
  const publishedIds = fullContests.filter(contest => contest.status === "published").map(contest => contest.id);
  const groupIds = fullContests.flatMap(contest => contest.group_id ? [contest.group_id] : []);
  const [candidates, tallies, groups] = await Promise.all([
    loadResultCandidates(db, fullIds, { publishedContestIds: publishedIds }),
    loadVisibleContestTallies(db, fullIds, { includeAdminOverride: false, publishedContestIds: publishedIds }),
    fetchRowsByIds<{ id: string; love_vote_weight: number }>(groupIds, ids => db.from("contest_groups")
      .select("id,love_vote_weight", { count: "exact" }).in("id", ids).order("id")),
  ]);
  if (candidates.error || tallies.error || groups.error) {
    throw new Error("读取角色公开成绩失败。", { cause: candidates.error ?? tallies.error ?? groups.error });
  }

  const candidatesByContest = byContest(candidates.data ?? []);
  const settledDuelIds = fullContests.filter(contest =>
    (contest.status === "closed" || contest.status === "published") && candidatesByContest.get(contest.id)?.length === 2,
  ).map(contest => contest.id);
  const [characterLinks, matchResult] = await Promise.all([
    loadCandidateCharacterLinks((candidates.data ?? []).map(candidate => candidate.id)),
    fetchRowsByIds(settledDuelIds, ids => createRequiredServiceClient().from("tournament_matches")
      .select("contest_id,winner_entry_id,loser_entry_id", { count: "exact" }).in("contest_id", ids).order("id")),
  ]);
  if (matchResult.error) console.error("读取角色淘汰赛结算胜者失败。", matchResult.error.message);

  // Recheck after loading scores so a publication or calling change cannot
  // leave a weighted score associated with an older visibility decision.
  const currentContests = [...fullContests, ...callingContests];
  const currentVisibility = await loadContestResultVisibilityByContest(db, currentContests, { includeAdminOverride: false });
  const talliesByContest = byContest(tallies.tallies);
  const weightByGroup = new Map((groups.data ?? []).map(group => [group.id, Number(group.love_vote_weight)]));

  const calling: ContestHistoryLink[] = [];
  const items = currentContests.flatMap<ContestHistoryItem>(contest => {
    const currentRule = currentVisibility.get(contest.id);
    const base = { id: contest.id, title: contest.title, date: contestDate(contest) };
    if (currentRule?.resultPageVisible && currentRule.callingProgressVisible) {
      calling.push(base);
      return [];
    }
    const initialRule = visibility.get(contest.id);
    if (!initialRule?.fullResultsVisible || !currentRule?.fullResultsVisible) return [];

    const weight = contest.group_id ? weightByGroup.get(contest.group_id) : 1;
    if (!weight || !Number.isFinite(weight)) return [];
    const targetIds = new Set(targetsByContest.get(contest.id)?.map(candidate => candidate.id));
    const contestCandidates = candidatesByContest.get(contest.id) ?? [];
    const showWeightedLoveScore = initialRule.showWeightedLoveScore && currentRule.showWeightedLoveScore;
    const visibleScores = tallyResultsFromAggregates({
      candidates: contestCandidates,
      tallies: talliesByContest.get(contest.id) ?? [],
      loveVoteWeight: weight,
      showWeightedLoveScore,
    });
    const targetScores = visibleScores.filter(result => targetIds.has(result.candidateId));
    if (targetScores.length === 0) return [];

    const isDuel = visibleScores.length === 2;
    const opponent = isDuel && targetScores.length === 1 ? visibleScores.find(result => !targetIds.has(result.candidateId)) : null;
    const settled = contest.status === "closed" || contest.status === "published";
    const breakdownVisible = settled && showWeightedLoveScore;
    const matches = matchResult.data?.filter(match => match.contest_id === contest.id);
    const match = matches?.length === 1 ? matches[0] : matches?.length === 0 ? null : undefined;
    const duelWinnerId = isDuel && settled ? resolveDuelWinnerCandidateId(visibleScores.map(result => ({
      candidateId: result.candidateId,
      position: result.position,
      tournamentEntryId: characterLinks.get(result.candidateId)?.tournamentEntryId,
    })), match) : null;
    // Use the same participant order and 16-participant preview as GroupContestControl.
    const displayedScores = isDuel
      ? contestCandidates.map(candidate => visibleScores.find(result => result.candidateId === candidate.id)!)
      : visibleScores.slice(0, 16);
    const participants = displayedScores.map((result): TournamentMatchTooltipParticipant => ({
      name: candidateDisplayName(result.name, characterLinks.get(result.candidateId)),
      characterId: characterLinks.get(result.candidateId)?.characterId ?? null,
      imageUrl: getPublicImageUrl(result.imagePath),
      score: result.score,
      normalScore: isDuel && breakdownVisible ? result.normalScore : null,
      loveScore: isDuel && breakdownVisible ? result.loveScore : null,
      loveVoteCount: isDuel && breakdownVisible ? result.loveVoteCount : null,
      isWinner: isDuel ? result.candidateId === duelWinnerId : settled && result.position === 1,
    }));
    const tooltip: TournamentMatchTooltipData = {
      contestId: contest.id,
      voteHref: contestVoteHref(contest.id, contest.group_id),
      contestTitle: contest.title,
      status: contest.status,
      scheduledStartsAt: contest.voting_starts_at,
      scheduledEndsAt: contest.voting_ends_at,
      resultVisible: true,
      breakdownVisible,
      loveVoteWeight: breakdownVisible ? weight : null,
      tiebreakExplanation: null,
      left: isDuel ? participants[0] : null,
      right: isDuel ? participants[1] : null,
      ...(isDuel ? {} : { participants }),
    };
    return [{
      ...base,
      tooltip,
      participantCount: visibleScores.length,
      opponent: opponent ? { name: candidateDisplayName(opponent.name, characterLinks.get(opponent.candidateId)), score: opponent.score, characterId: characterLinks.get(opponent.candidateId)?.characterId ?? null } : null,
      candidates: targetScores.map(result => ({
        id: result.candidateId, name: candidateDisplayName(result.name, characterLinks.get(result.candidateId)), score: result.score, rank: result.rank,
      })),
    }];
  });
  return { items, calling, page, totalPages, totalCount };
}
