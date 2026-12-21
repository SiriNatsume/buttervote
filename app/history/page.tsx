import type { Metadata } from "next";
import { TournamentHistoryCard } from "@/components/tournament-history-card";
import { getPublishedTournamentHistory } from "@/lib/published-results";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "历届赛事总览 | Butter Vote" };

export default async function TournamentHistoryPage() {
  const results = await getPublishedTournamentHistory();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-3xl font-semibold">历届赛事总览</h1>
      {results.length === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">暂无已收录的赛事结果。</p>
      ) : (
        <div className="space-y-4">
          {results.map(result => <TournamentHistoryCard key={result.id} result={result} />)}
        </div>
      )}
    </div>
  );
}
