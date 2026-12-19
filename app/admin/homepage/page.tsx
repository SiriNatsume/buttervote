import Link from "next/link";
import { HomepageBracketForm } from "@/components/homepage-bracket-form";
import { HomepageHeroForm } from "@/components/homepage-hero-form";
import { HomepageHeroUploader } from "@/components/homepage-hero-uploader";
import { SiteNavigationForm } from "@/components/site-navigation-form";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { getSiteNavigationSettings } from "@/lib/site-navigation";
import { createServerDataClient } from "@/lib/supabase/server-data";
import { fetchAllRows } from "@/lib/supabase-pagination";
import type { HomepageBracketValue, HomepageHeroValue } from "@/lib/types";

export default async function AdminHomepagePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireAdmin();
  const query = await searchParams;
  const supabase = await createServerDataClient();
  const [
    { data: groups },
    { data: contests },
    { data: tournaments },
    { data: results, error: resultsError },
    { data: heroSetting },
    { data: bracketSetting },
    navigation,
  ] =
    await Promise.all([
      supabase
        .from("contest_groups")
        .select("id,name")
        .order("created_at", { ascending: false }),
      supabase
        .from("contests")
        .select("id,title,group_id")
        .is("archived_at", null)
        .neq("status", "draft")
        .order("created_at", { ascending: false }),
      supabase
        .from("tournaments")
        .select("id,name")
        .neq("status", "archived")
        .order("created_at", { ascending: false }),
      fetchAllRows(() => supabase.from("results").select("id,title").eq("status", "published")
        .order("event_date", { ascending: false, nullsFirst: false }).order("title").order("id")),
      supabase
        .from("site_settings")
        .select("value")
        .eq("key", "homepage_hero")
        .maybeSingle(),
      supabase
        .from("site_settings")
        .select("value")
        .eq("key", "homepage_bracket")
        .maybeSingle(),
      getSiteNavigationSettings(),
    ]);
  if (resultsError) throw new Error("读取首页可推荐的最终排名失败。", { cause: resultsError });
  const heroValue = (heroSetting?.value ?? null) as HomepageHeroValue | null;
  const bracketValue = (bracketSetting?.value ?? null) as HomepageBracketValue | null;
  const groupOptions = (groups ?? []).map((group) => ({
    id: group.id,
    label: group.name,
  }));
  const tournamentOptions = (tournaments ?? []).map((tournament) => ({
    id: tournament.id,
    label: tournament.name,
  }));

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-normal">首页</h1>
          <p className="mt-3 text-muted-foreground">
            设置首页推荐内容、对阵图、投票和提名入口。
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <Button asChild variant="outline">
            <Link href="/admin">返回后台</Link>
          </Button>
        </div>
      </div>

      {query.error ? (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {query.error}
        </div>
      ) : null}

      {query.saved ? (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">
          已保存。
        </div>
      ) : null}

      <Card className="mb-6">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle>投票与提名入口</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <SiteNavigationForm
            groups={groupOptions}
            contests={(contests ?? []).map((contest) => ({ id: contest.id, label: contest.title, groupId: contest.group_id }))}
            value={navigation}
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader className="p-4 sm:p-6">
            <CardTitle>Hero 内容</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
            <HomepageHeroForm
              groups={groupOptions}
              contests={(contests ?? []).map((contest) => ({
                id: contest.id,
                label: contest.title,
              }))}
              tournaments={tournamentOptions}
              results={(results ?? []).map(result => ({ id: result.id, label: result.title }))}
              value={heroValue}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 sm:p-6">
            <CardTitle>Hero 图片</CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
            {heroValue?.featuredType === "result" && (
              <p className="mb-3 text-sm text-muted-foreground">当前 Hero 展示排名控件，图片配置用于图片型推荐。</p>
            )}
            <HomepageHeroUploader
              value={{
                imagePath: heroValue?.imagePath ?? null,
                imageWidth: null,
                imageHeight: null,
                imageSize: null,
              }}
            />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle>首页对阵图</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <HomepageBracketForm
            tournaments={tournamentOptions}
            value={bracketValue}
          />
        </CardContent>
      </Card>
    </div>
  );
}
