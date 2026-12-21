import Link from "next/link";
import { HistoryOverviewForm, type HistoryResultOption } from "@/components/history-overview-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { HISTORY_OVERVIEW_SETTING, historyOverviewSchema } from "@/lib/history-overview";
import { HISTORY_OVERVIEW_HREF } from "@/lib/navigation-layout";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { fetchAllRows } from "@/lib/supabase-pagination";

export default async function AdminHistoryPage() {
  await requireAdmin();
  const supabase = await createServerDataClient();
  const db = createRequiredServiceClient();
  const [settings, results] = await Promise.all([
    supabase.from("site_settings").select("value,updated_at").eq("key", HISTORY_OVERVIEW_SETTING).maybeSingle(),
    fetchAllRows(() => db.from("results").select("id,title,event_date,status,image_path", { count: "exact" })
      .order("event_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).order("id")),
  ]);
  if (settings.error || results.error) throw new Error("读取历届赛事总览设置失败。");
  const options: HistoryResultOption[] = results.data.map(({ image_path, ...result }) => ({ ...result, hasImage: Boolean(image_path) }));
  const config = settings.data ? historyOverviewSchema.parse(settings.data.value) : null;
  const resultIds = config?.resultIds ?? options.filter(result => result.status === "published").map(result => result.id);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">历届赛事总览管理</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href={HISTORY_OVERVIEW_HREF}>查看总览</Link></Button>
          <Button asChild variant="outline"><Link href="/admin">返回后台</Link></Button>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>收录赛事与展示顺序</CardTitle>
          <p className="text-sm text-muted-foreground">赛事资料来自最终排名，待发布的榜单会暂时隐藏。首次保存前，默认收录所有已发布的榜单并按赛事日期倒序展示。</p>
        </CardHeader>
        <CardContent>
          <HistoryOverviewForm key={settings.data?.updated_at ?? "default"} resultIds={resultIds} revision={settings.data?.updated_at ?? null} options={options} />
        </CardContent>
      </Card>
    </div>
  );
}
