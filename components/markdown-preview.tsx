"use client";

import { useEffect, useMemo, useState } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import type { ResultDetail } from "@/lib/competition-results";
import { parseCompetitionMarkup, type CompetitionCharacters } from "@/lib/markdown-competition";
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

  const competitionMarkup = useMemo(() => parseCompetitionMarkup(source), [source]);
  const characterKey = competitionMarkup.characterIds.slice().sort().join(",");
  const [loadedCharacters, setLoadedCharacters] = useState<{ key: string; characters: CompetitionCharacters } | null>(null);
  useEffect(() => {
    if (!characterKey) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/markdown-competition/characters", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(characterKey.split(",")),
          signal: controller.signal,
          cache: "no-store",
        });
        const characters = response.ok ? await response.json() as CompetitionCharacters : {};
        if (!controller.signal.aborted) setLoadedCharacters({ key: characterKey, characters });
      } catch {
        if (!controller.signal.aborted) setLoadedCharacters({ key: characterKey, characters: {} });
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [characterKey]);

  return <MarkdownRenderer source={source} preview
    results={loaded?.key === referenceKey ? loaded.results : undefined}
    loadingResults={Boolean(referenceKey && loaded?.key !== referenceKey)}
    competitionMarkup={competitionMarkup}
    competitionCharacters={loadedCharacters?.key === characterKey ? loadedCharacters.characters : undefined}
    loadingCompetitionCharacters={Boolean(characterKey && loadedCharacters?.key !== characterKey)} />;
}
