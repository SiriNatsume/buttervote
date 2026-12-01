"use client";

import { useState } from "react";

// Searching opens matches by default; manual collapses belong to that search.
// The ordinary browsing state survives entering and clearing a search.
export function useGroupExpansion(query: string, groupKeys: string[], initialOpenKeys: string[]) {
  const [normalOpenIds, setNormalOpenIds] = useState(() => new Set(initialOpenKeys));
  const [searchClosed, setSearchClosed] = useState<{ query: string; ids: Set<string> } | null>(null);
  const openGroupIds = query
    ? new Set(groupKeys.filter((key) => searchClosed?.query !== query || !searchClosed.ids.has(key)))
    : normalOpenIds;

  function toggleGroup(key: string) {
    if (query) {
      setSearchClosed((current) => {
        const ids = new Set(current?.query === query ? current.ids : []);
        if (ids.has(key)) ids.delete(key);
        else ids.add(key);
        return { query, ids };
      });
    } else {
      setNormalOpenIds((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    }
  }

  function expandAll() {
    if (query) setSearchClosed({ query, ids: new Set() });
    else setNormalOpenIds(new Set(groupKeys));
  }

  function collapseAll() {
    if (query) setSearchClosed({ query, ids: new Set(groupKeys) });
    else setNormalOpenIds(new Set());
  }

  return { openGroupIds, toggleGroup, expandAll, collapseAll };
}
