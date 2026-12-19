import "server-only";

import { tallyResultsFromAggregates } from "@/lib/aggregate-tallies";
import { loadResultCandidates } from "@/lib/result-candidates";
import { loadContestResultVisibilityByContest } from "@/lib/result-visibility";
import { createPublicClient } from "@/lib/supabase/public";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchAllRows, fetchRowsByIds } from "@/lib/supabase-pagination";
import { loadVisibleContestTallies } from "@/lib/visible-result-tallies";
import type { Candidate, Contest } from "@/lib/types";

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
type ContestHistoryItem = ContestHistoryLink & {
  candidates: { id: string; name: string; score: number; rank: number }[];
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

  const targetsByContest = byContest([...(direct.data ?? []), ...(linked.data ?? [])]);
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
  const publicResults = chronological.filter(contest => visibility.get(contest.id)?.fullResultsVisible);
  const totalCount = publicResults.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / CONTESTS_PER_PAGE));
  const page = Math.max(1, Math.min(requestedPage, totalPages));
  const start = (page - 1) * CONTESTS_PER_PAGE;
  const fullContests = publicResults.slice(start, start + CONTESTS_PER_PAGE);
  const callingContests = page === 1 ? chronological.filter(contest => {
    const status = visibility.get(contest.id);
    return status?.resultPageVisible && status.callingProgressVisible;
  }) : [];
  const fullIds = fullContests.map(contest => contest.id);
  const groupIds = fullContests.flatMap(contest => contest.group_id ? [contest.group_id] : []);
  const [candidates, tallies, groups] = await Promise.all([
    loadResultCandidates(db, fullIds),
    loadVisibleContestTallies(db, fullIds, { includeAdminOverride: false }),
    fetchRowsByIds<{ id: string; love_vote_weight: number }>(groupIds, ids => db.from("contest_groups")
      .select("id,love_vote_weight", { count: "exact" }).in("id", ids).order("id")),
  ]);
  if (candidates.error || tallies.error || groups.error) {
    throw new Error("读取角色公开成绩失败。", { cause: candidates.error ?? tallies.error ?? groups.error });
  }

  // Recheck after loading scores so a publication or calling change cannot
  // leave a weighted score associated with an older visibility decision.
  const currentContests = [...fullContests, ...callingContests];
  const currentVisibility = await loadContestResultVisibilityByContest(db, currentContests, { includeAdminOverride: false });
  const candidatesByContest = byContest(candidates.data ?? []);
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
    const visibleScores = tallyResultsFromAggregates({
      candidates: candidatesByContest.get(contest.id) ?? [],
      tallies: talliesByContest.get(contest.id) ?? [],
      loveVoteWeight: weight,
      showWeightedLoveScore: initialRule.showWeightedLoveScore && currentRule.showWeightedLoveScore,
    }).filter(result => targetIds.has(result.candidateId));
    return visibleScores.length > 0 ? [{
      ...base,
      candidates: visibleScores.map(result => ({
        id: result.candidateId, name: result.name, score: result.score, rank: result.rank,
      })),
    }] : [];
  });
  return { items, calling, page, totalPages, totalCount };
}
