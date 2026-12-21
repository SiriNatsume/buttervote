import type { CompetitionResult, ResultPlacement } from "@/lib/types";
import type { ResultDisplayGroup } from "@/lib/result-display-groups";
import { sitePageHref } from "@/lib/site-pages";
import { formatContestOrdinal } from "@/lib/contest-rank-styles";

export type ResultDetail = Pick<CompetitionResult,
  "id" | "title" | "event_date" | "tournament_id" | "status" | "published_at" | "revision" | "rule_version"
> & {
  has_image: boolean;
  display_groups: ResultDisplayGroup[];
  homepage_group_id: string | null;
  page: { id: string; title: string; slug: string; visibility: "public" | "admin_only" } | null;
  placements: Array<Omit<ResultPlacement, "result_id"> & {
    name: string;
    character_name: string | null;
    avatar_path: string | null;
    work_names: string[];
  }>;
};

export type AdminResultDetail = ResultDetail & {
  source_contests: Array<{ id: string; title: string | null }>;
};

export function formatResultRank(from: number, to: number) {
  return from === to ? formatContestOrdinal(from) : `${formatContestOrdinal(from)} – ${formatContestOrdinal(to)}`;
}

export function resultDestinationHref(pageSlug: string | null | undefined, groupId: string | null) {
  if (pageSlug) return sitePageHref(pageSlug);
  return groupId ? "/groups/" + groupId : null;
}
