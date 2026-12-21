import { cache } from "react";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { buildActivityBreadcrumbs, getActivitySection, type NavigationContest, type NavigationGroup } from "@/lib/page-navigation";
import { getSiteNavigationData } from "@/lib/site-navigation";
import { createClient } from "@/lib/supabase/server";

const getBreadcrumbGroup = cache(async (id: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("contest_groups").select("id,name").eq("id", id).maybeSingle();
  if (error) throw new Error(`Failed to load breadcrumb activity group: ${error.message}`);
  return data;
});

export async function ActivityBreadcrumb({ group, contest, current, className }: {
  group?: NavigationGroup | null;
  contest?: NavigationContest;
  current?: string;
  className?: string;
}) {
  const [navigation, parent] = await Promise.all([
    getSiteNavigationData(),
    group === undefined && contest?.group_id ? getBreadcrumbGroup(contest.group_id) : group,
  ]);
  const section = getActivitySection(navigation, {
    groupId: contest?.group_id ?? parent?.id,
    contestId: contest?.id,
  });
  return <PageBreadcrumb items={buildActivityBreadcrumbs(navigation, { group: parent, contest, current })} section={section} className={className} />;
}
