export const SITE_SECTIONS = ["home", "results", "history", "hall-of-fame", "characters"] as const;
export type SiteSection = typeof SITE_SECTIONS[number];

export const SITE_SECTION_LABELS: Record<SiteSection, string> = {
  home: "活动首页",
  results: "赛程结果",
  history: "历史赛事",
  "hall-of-fame": "冠军殿堂",
  characters: "角色查询",
};

export const HISTORY_TARGET_TYPES = ["group", "contest", "page"] as const;
export type HistoryTargetType = typeof HISTORY_TARGET_TYPES[number];

export type HistoryNavigationItem = {
  targetType: HistoryTargetType;
  targetId: string;
  label: string | null;
};

export type NavigationLayout = {
  version: 1;
  items: { section: SiteSection; visible: boolean }[];
  historyItems: HistoryNavigationItem[];
};

export const DEFAULT_NAVIGATION_LAYOUT: NavigationLayout = {
  version: 1,
  items: SITE_SECTIONS.map(section => ({ section, visible: true })),
  historyItems: [],
};

export type HistoryNavigationLink = HistoryNavigationItem & { href: string; label: string };

export function historyTargetKey(item: Pick<HistoryNavigationItem, "targetType" | "targetId">) {
  return `${item.targetType}:${item.targetId}`;
}

export function resolveHistoryLinks(items: HistoryNavigationItem[], destinations: ReadonlyMap<string, { href: string; label: string }>): HistoryNavigationLink[] {
  return items.flatMap(item => {
    const destination = destinations.get(historyTargetKey(item));
    return destination ? [{ ...item, href: destination.href, label: item.label || destination.label }] : [];
  });
}
