import type { CompetitionResult, ResultPlacement } from "@/lib/types";

export type ResultDetail = Pick<CompetitionResult,
  "id" | "title" | "event_date" | "tournament_id" | "status" | "published_at" | "revision" | "rule_version"
> & {
  page: { id: string; title: string; slug: string; visibility: "public" | "admin_only" } | null;
  placements: Array<Omit<ResultPlacement, "result_id"> & {
    name: string;
    character_name: string | null;
  }>;
};

export type AdminResultDetail = ResultDetail & {
  source_contests: Array<{ id: string; title: string | null }>;
};

export function formatResultRank(from: number, to: number) {
  return from === to ? String(from) : `${from}–${to}`;
}
