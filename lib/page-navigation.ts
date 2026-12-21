import type { SiteNavigationValue } from "./types";
import { HISTORY_OVERVIEW_HREF, SITE_SECTION_LABELS, type HistoryNavigationLink, type SiteSection } from "./navigation-layout";

export type { SiteSection } from "./navigation-layout";

export type PageSection = { pathname: string; section: SiteSection };

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

export type NavigationGroup = { id: string; name: string };
export type NavigationContest = { id: string; title: string; group_id: string | null };

export type SiteNavigationData = {
  items: SiteSection[];
  resultsHref: string | null;
  resultsGroupIds: string[];
  // Includes both individually assigned contests and visible children of assigned groups.
  resultsContestIds: string[];
  historyGroupIds: string[];
  historyContestIds: string[];
  historyLinks: HistoryNavigationLink[];
};

type ActivityMembership = Pick<SiteNavigationData, "resultsGroupIds" | "resultsContestIds"> &
  Partial<Pick<SiteNavigationData, "historyGroupIds" | "historyContestIds">>;

export function getResultsMembership(settings: SiteNavigationValue) {
  return {
    resultsGroupIds: settings.resultsGroupId ? [settings.resultsGroupId] : [],
    resultsContestIds: settings.resultsContestId ? [settings.resultsContestId] : [],
  };
}

export function getResultsHref(settings: SiteNavigationValue) {
  if (settings.resultsGroupId) return `/groups/${settings.resultsGroupId}`;
  if (settings.resultsContestId) return `/contests/${settings.resultsContestId}`;
  return null;
}

export function updateNavigationTargets(
  previous: SiteNavigationValue,
  targets: Pick<SiteNavigationValue, "resultsGroupId" | "resultsContestId"> & Partial<Pick<SiteNavigationValue, "nominationContestId">>,
): SiteNavigationValue {
  return { ...targets, nominationContestId: targets.nominationContestId === undefined ? previous.nominationContestId : targets.nominationContestId };
}

export function getActivitySection(
  membership: ActivityMembership,
  input: { groupId?: string | null; contestId?: string },
): SiteSection {
  if ((input.groupId && membership.resultsGroupIds.includes(input.groupId)) ||
    (input.contestId && membership.resultsContestIds.includes(input.contestId))) return "results";
  if ((input.groupId && membership.historyGroupIds?.includes(input.groupId)) ||
    (input.contestId && membership.historyContestIds?.includes(input.contestId))) return "history";
  return "home";
}

export function getPageSection(pathname: string, navigation: SiteNavigationData): SiteSection | null {
  const path = pathname.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (path === HISTORY_OVERVIEW_HREF || path.startsWith(`${HISTORY_OVERVIEW_HREF}/`)
    || path === "/hall-of-fame" || path.startsWith("/hall-of-fame/")) return "history";
  if (path === "/characters" || path.startsWith("/characters/")) return "characters";
  if (navigation.historyLinks.some(link => link.targetType === "page" && link.href === path)) return "history";
  const group = /^\/groups\/([^/]+)(?:\/|$)/.exec(path);
  if (group) return getActivitySection(navigation, { groupId: group[1] });
  const contest = /^\/contests\/([^/]+)(?:\/|$)/.exec(path);
  if (contest) return getActivitySection(navigation, { contestId: contest[1] });
  return null;
}

export function getActiveSection(
  pathname: string,
  navigation: SiteNavigationData,
  currentPage: PageSection | null,
) {
  return currentPage?.pathname === pathname
    ? currentPage.section
    : getPageSection(pathname, navigation);
}

export function buildActivityBreadcrumbs(
  membership: ActivityMembership,
  input: {
    group?: NavigationGroup | null;
    contest?: NavigationContest;
    current?: string;
  },
): BreadcrumbItem[] {
  const section = getActivitySection(membership, {
    groupId: input.contest?.group_id ?? input.group?.id,
    contestId: input.contest?.id,
  });
  // The results tab opens an assigned resource directly, so it has no separate
  // directory page. Keep the section label distinct from the resource link.
  const items: BreadcrumbItem[] = [section === "home"
    ? { label: SITE_SECTION_LABELS.home, href: "/" }
    : section === "history" ? { label: SITE_SECTION_LABELS.history, href: HISTORY_OVERVIEW_HREF }
      : { label: SITE_SECTION_LABELS[section] }];

  // An individually assigned contest can belong to a different section from
  // its group. Only show parents that belong to the same section.
  if (input.group && getActivitySection(membership, { groupId: input.group.id }) === section) {
    items.push({ label: input.group.name, href: `/groups/${input.group.id}` });
  }
  if (input.contest) {
    items.push({ label: input.contest.title, href: `/contests/${input.contest.id}` });
  }
  if (input.current) items.push({ label: input.current });
  const current = items.at(-1);
  if (current) delete current.href;
  return items;
}
