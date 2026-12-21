import "server-only";

import { cache } from "react";
import { unstable_cache } from "next/cache";
import { getResultsMembership, type SiteNavigationData } from "@/lib/page-navigation";
import { createPublicClient } from "@/lib/supabase/public";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { getPublicSiteSettings, PUBLIC_SETTINGS_TAG } from "@/lib/site-settings";
import { fetchRowsByIds } from "@/lib/supabase-pagination";
import type { SiteNavigationValue } from "@/lib/types";
import { navigationLayoutSchema, siteNavigationSettingsSchema } from "@/lib/validation/site-navigation";
import { DEFAULT_NAVIGATION_LAYOUT, resolveHistoryLinks, type NavigationLayout } from "@/lib/navigation-layout";
import { sitePageHref } from "@/lib/site-pages";

const defaultResultsGroupId = "3098422a-97aa-482d-a9e6-a4d7e8a67f43";

export const getSiteNavigationSettings = cache(
  async (): Promise<SiteNavigationValue> => {
    const settings = await getPublicSiteSettings();
    const parsed = siteNavigationSettingsSchema.safeParse(settings.get("site_navigation"));
    return parsed.success
      ? parsed.data
      : { resultsGroupId: defaultResultsGroupId, nominationContestId: null };
  },
);

const loadNavigationLayout = unstable_cache(async (): Promise<NavigationLayout> => {
  const { data, error } = await createRequiredServiceClient().from("site_settings")
    .select("value").eq("key", "site_navigation_layout").maybeSingle();
  if (error) throw new Error(`Failed to load navigation layout: ${error.message}`);
  const parsed = navigationLayoutSchema.safeParse(data?.value);
  return parsed.success ? parsed.data : DEFAULT_NAVIGATION_LAYOUT;
}, ["site-navigation-layout-v1", process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""], { revalidate: 60, tags: [PUBLIC_SETTINGS_TAG] });

const getSiteNavigationLayout = cache(loadNavigationLayout);

export const getSiteNavigationData = cache(async (): Promise<SiteNavigationData> => {
  const [settings, layout] = await Promise.all([getSiteNavigationSettings(), getSiteNavigationLayout().catch(error => {
    console.error("Failed to read navigation layout", error instanceof Error ? error.message : "layout unavailable");
    return DEFAULT_NAVIGATION_LAYOUT;
  })]);
  const visibleSections = layout.items.filter(item => item.visible).map(item => item.section);
  const membership = visibleSections.includes("results") ? getResultsMembership(settings) : { resultsGroupIds: [], resultsContestIds: [] };
  const historyItems = visibleSections.includes("history") ? layout.historyItems : [];
  const groupIds = [...membership.resultsGroupIds, ...historyItems.filter(item => item.targetType === "group").map(item => item.targetId)];
  const contestIds = [...membership.resultsContestIds, ...historyItems.filter(item => item.targetType === "contest").map(item => item.targetId)];
  const pageIds = historyItems.filter(item => item.targetType === "page").map(item => item.targetId);

  // Resolve targets on every request using an anonymous client, including when
  // an administrator is viewing the site or a cached layout contains old IDs.
  const db = createPublicClient();
  const [groups, contests, pages, children] = await Promise.all([
    fetchRowsByIds(groupIds, ids => db.from("contest_groups").select("id,name", { count: "exact" }).in("id", ids).order("id")),
    fetchRowsByIds(contestIds, ids => db.from("contests").select("id,title", { count: "exact" }).in("id", ids).is("archived_at", null).neq("status", "draft").order("id")),
    fetchRowsByIds(pageIds, ids => db.from("site_pages").select("id,title,slug", { count: "exact" }).in("id", ids).eq("visibility", "public").order("id")),
    fetchRowsByIds(groupIds, ids => db.from("contests").select("id,group_id", { count: "exact" }).in("group_id", ids).is("archived_at", null).neq("status", "draft").order("id")),
  ]);
  const destinations = new Map<string, { href: string; label: string }>();
  for (const group of groups.data ?? []) destinations.set(`group:${group.id}`, { href: `/groups/${group.id}`, label: group.name });
  for (const contest of contests.data ?? []) destinations.set(`contest:${contest.id}`, { href: `/contests/${contest.id}`, label: contest.title });
  for (const page of pages.data ?? []) destinations.set(`page:${page.id}`, { href: sitePageHref(page.slug), label: page.title });
  if (groups.error || contests.error || pages.error) console.error("Failed to resolve navigation destinations", groups.error ?? contests.error ?? pages.error);

  const resultGroupIds = membership.resultsGroupIds.filter(id => destinations.has(`group:${id}`));
  const resultContestIds = membership.resultsContestIds.filter(id => destinations.has(`contest:${id}`));
  const resultsHref = resultGroupIds.length ? `/groups/${resultGroupIds[0]}` : resultContestIds.length ? `/contests/${resultContestIds[0]}` : null;
  const historyLinks = resolveHistoryLinks(historyItems, destinations);
  const historyGroupIds = historyLinks.filter(item => item.targetType === "group").map(item => item.targetId);
  const historyContestIds = historyLinks.filter(item => item.targetType === "contest").map(item => item.targetId);
  if (children.error) console.error("Failed to resolve navigation activity relationships", children.error);
  for (const child of children.data ?? []) {
    if (child.group_id && resultGroupIds.includes(child.group_id)) resultContestIds.push(child.id);
    if (child.group_id && historyGroupIds.includes(child.group_id)) historyContestIds.push(child.id);
  }

  return {
    items: visibleSections.filter(section => section !== "history" || historyLinks.length > 0),
    resultsHref,
    resultsGroupIds: resultGroupIds,
    resultsContestIds: [...new Set(resultContestIds)],
    historyGroupIds,
    historyContestIds: [...new Set(historyContestIds)],
    historyLinks,
  };
});
