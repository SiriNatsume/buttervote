"use client";

import { useEffect, useMemo, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import type { ResultDetail } from "@/lib/competition-results";
import { extractResultReferences } from "@/lib/markdown-result-references";

export function MarkdownPreview({ source }: { source: string }) {
  const referenceKey = useMemo(() => extractResultReferences(source).sort().join(","), [source]);
  const [loaded, setLoaded] = useState<{ key: string; results: Record<string, ResultDetail | null> } | null>(null);

  useEffect(() => {
    if (!referenceKey) return;
    const controller = new AbortController();
    Promise.all(referenceKey.split(",").map(async id => {
      try {
        const response = await fetch("/api/results/" + id, { cache: "no-store", signal: controller.signal });
        const result = response.ok ? await response.json() as ResultDetail : null;
        return [id, result] as const;
      } catch {
        return [id, null] as const;
      }
    })).then(entries => {
      if (!controller.signal.aborted) setLoaded({ key: referenceKey, results: Object.fromEntries(entries) });
    });
    return () => controller.abort();
  }, [referenceKey]);

  return <MarkdownRenderer source={source} preview
    results={loaded?.key === referenceKey ? loaded.results : undefined}
    loadingResults={Boolean(referenceKey && loaded?.key !== referenceKey)} />;
}
