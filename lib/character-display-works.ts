import type { CharacterMetadata } from "@/lib/types";

export type DisplayWorksConfig = Pick<CharacterMetadata, "works" | "custom_display_works">;

export function normalizeDisplayWorks(config: DisplayWorksConfig): DisplayWorksConfig {
  if (config.custom_display_works !== undefined || config.works.some(work => work.display_order !== undefined)) {
    return { works: config.works, custom_display_works: config.custom_display_works ?? [] };
  }
  return {
    works: config.works.map((work, index) => ({ ...work, display_order: index === 0 ? 1 : index === 1 ? 2 : null })),
    custom_display_works: [],
  };
}

export function getDisplayWorkNames(config: DisplayWorksConfig): string[] {
  const normalized = normalizeDisplayWorks(config);
  return [...normalized.works, ...(normalized.custom_display_works ?? [])]
    .filter(work => work.display_order != null)
    .sort((a, b) => a.display_order! - b.display_order!)
    .map(work => work.name);
}

export function displayWorkConfigError(config: DisplayWorksConfig): string | null {
  const normalized = normalizeDisplayWorks(config);
  const selected = [...normalized.works, ...(normalized.custom_display_works ?? [])]
    .filter(work => work.display_order != null)
    .sort((a, b) => a.display_order! - b.display_order!);
  if (selected.length < 1 || selected.length > 2 ||
    selected.some((work, index) => work.display_order !== index + 1 || !work.name.trim()) ||
    new Set(selected.map(work => work.name.trim())).size !== selected.length) {
    return "请选择 1–2 个不同的主显示作品，并设置有效顺序。";
  }
  return null;
}
