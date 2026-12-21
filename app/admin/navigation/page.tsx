import Link from "next/link";
import { NavigationLayoutForm, type HistoryNavigationOption } from "@/components/navigation-layout-form";
import { SiteNavigationForm } from "@/components/site-navigation-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { getSiteNavigationSettings } from "@/lib/site-navigation";
import { createPublicClient } from "@/lib/supabase/public";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { fetchAllRows } from "@/lib/supabase-pagination";
import { navigationLayoutSchema } from "@/lib/validation/site-navigation";
import { DEFAULT_NAVIGATION_LAYOUT } from "@/lib/navigation-layout";

export default async function AdminNavigationPage() {
  await requireAdmin();
  const db = await createServerDataClient();
  const publicDb = createPublicClient();
  const [layout, settings, groups, contests, pages] = await Promise.all([
    db.from("site_settings").select("value,updated_at").eq("key", "site_navigation_layout").maybeSingle(),
    getSiteNavigationSettings(),
    fetchAllRows(() => publicDb.from("contest_groups").select("id,name", { count: "exact" }).order("created_at", { ascending: false }).order("id")),
    fetchAllRows(() => publicDb.from("contests").select("id,title,group_id", { count: "exact" }).is("group_id", null).is("archived_at", null).neq("status", "draft").order("created_at", { ascending: false }).order("id")),
    fetchAllRows(() => publicDb.from("site_pages").select("id,title", { count: "exact" }).eq("visibility", "public").order("title").order("id")),
  ]);
  if (layout.error || groups.error || contests.error || pages.error) throw new Error("读取导航管理设置失败。");
  const parsed = navigationLayoutSchema.safeParse(layout.data?.value);
  const value = parsed.success ? parsed.data : DEFAULT_NAVIGATION_LAYOUT;
  const options: HistoryNavigationOption[] = [
    ...groups.data.map(group => ({ targetType: "group" as const, targetId: group.id, label: group.name })),
    ...contests.data.map(contest => ({ targetType: "contest" as const, targetId: contest.id, label: contest.title })),
    ...pages.data.map(page => ({ targetType: "page" as const, targetId: page.id, label: page.title })),
  ];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">导航管理</h1>
        <Button asChild variant="outline"><Link href="/admin">返回后台</Link></Button>
      </div>
      <Card>
        <CardHeader><CardTitle>导航布局</CardTitle></CardHeader>
        <CardContent>
          <NavigationLayoutForm key={layout.data?.updated_at ?? "default"} value={value} revision={layout.data?.updated_at ?? null} options={options} />
          <Link href="/admin/history" className="mt-5 block text-sm text-primary underline-offset-4 hover:underline">管理历届总览收录的最终排名</Link>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>赛程结果默认入口</CardTitle></CardHeader>
        <CardContent>
          <SiteNavigationForm groups={groups.data.map(group => ({ id: group.id, label: group.name }))}
            contests={contests.data.map(contest => ({ id: contest.id, label: contest.title, groupId: contest.group_id }))}
            value={settings} resultsOnly />
        </CardContent>
      </Card>
    </div>
  );
}
