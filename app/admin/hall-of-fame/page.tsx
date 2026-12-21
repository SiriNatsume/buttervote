import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { HallOfFameAdmin } from "@/components/hall-of-fame-admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { getHallOfFamePosterUrl, hallOfFameIssues, resolveHallOfFamePoster } from "@/lib/hall-of-fame";
import { resultDestinationHref } from "@/lib/competition-results";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchAllRows } from "@/lib/supabase-pagination";
import { loadJourneyOpponentNames, resolveJourneyOpponents } from "@/lib/hall-of-fame-opponents";

export default async function HallOfFameAdminPage() {
  await requireAdmin();
  const supabase = createRequiredServiceClient();
  const [entriesResult, optionsResult, posterOptions] = await Promise.all([
    fetchAllRows(() => supabase.from("hall_of_fame_entries")
      .select("id,result_id,reviewed_character_id,title_override,work_name,champion_commentary,historical_journey,poster_path,thumbnail_path", { count: "exact" })
      .order("sort_order").order("created_at").order("id")),
    fetchAllRows(() => supabase.rpc("get_hall_of_fame_result_options", {}, { count: "exact" })
      .order("result_title").order("result_id")),
    fetchAllRows(() => supabase.rpc("get_hall_of_fame_poster_options", {}, { count: "exact" })
      .order("id")),
  ]);
  if (entriesResult.error || optionsResult.error || posterOptions.error) {
    console.error("[hall-of-fame] admin lookup failed", entriesResult.error ?? optionsResult.error ?? posterOptions.error);
    throw new Error("冠军殿堂条目加载失败，请稍后重试。");
  }

  const options = optionsResult.data ?? [];
  const opponentNames = await loadJourneyOpponentNames(entriesResult.data.map(entry => entry.historical_journey));
  const resultsById = new Map(options.map(result => [result.result_id, result]));
  const postersById = new Map((posterOptions.data ?? []).map(poster => [poster.id, poster]));
  const entries = (entriesResult.data ?? []).map(entry => {
    const result = entry.result_id ? resultsById.get(entry.result_id) : null;
    const available = postersById.get(entry.id);
    const posterPath = available?.poster_path ?? null;
    const poster = resolveHallOfFamePoster(posterPath, available?.thumbnail_path ?? null, result);
    return {
      id: entry.id,
      resultId: entry.result_id,
      reviewedCharacterId: entry.reviewed_character_id,
      titleOverride: entry.title_override,
      eventTitle: entry.title_override ?? result?.result_title ?? "未关联最终排名",
      winnerName: result?.winner_name ?? "冠军待确定",
      workName: entry.work_name,
      championCommentary: entry.champion_commentary,
      historicalJourney: resolveJourneyOpponents(entry.historical_journey, opponentNames),
      manualPosterUrl: getHallOfFamePosterUrl(posterPath),
      posterUrl: poster?.posterUrl ?? null,
      thumbnailUrl: poster?.thumbnailUrl ?? null,
      posterSource: poster?.source ?? null,
      posterWarning: entry.poster_path && !posterPath ? "手动海报文件缺失，请重新上传或使用赛事海报" : null,
      journeyHref: resultDestinationHref(result?.page_slug, result?.homepage_group_id ?? null),
      issues: hallOfFameIssues(result, {
        workName: entry.work_name,
        hasManualPoster: Boolean(posterPath),
        reviewedCharacterId: entry.reviewed_character_id,
        hasCuratedContent: Boolean(entry.champion_commentary || (!result?.tournament_id && entry.historical_journey.length)),
      }),
    };
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-normal">冠军殿堂管理</h1>
          <p className="mt-3 text-muted-foreground">管理历届胜者海报及其公开展示顺序。</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/admin"><ArrowLeft />返回管理后台</Link>
        </Button>
      </div>
      <Card>
        <CardHeader><CardTitle>展示条目</CardTitle></CardHeader>
        <CardContent>
          <HallOfFameAdmin entries={entries} results={options} />
        </CardContent>
      </Card>
    </div>
  );
}
