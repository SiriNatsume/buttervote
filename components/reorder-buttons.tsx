"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";

export function moveItem<T>(items: T[], index: number, offset: number) {
  const next = [...items];
  const target = index + offset;
  if (target < 0 || target >= next.length) return items;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function ReorderButtons({ index, count, label, onMove }: { index: number; count: number; label: string; onMove: (offset: number) => void }) {
  return <div className="flex shrink-0 gap-1">
    <Button type="button" variant="outline" size="icon" disabled={index === 0} aria-label={`上移${label}`} onClick={() => onMove(-1)}><ArrowUp className="size-4" /></Button>
    <Button type="button" variant="outline" size="icon" disabled={index === count - 1} aria-label={`下移${label}`} onClick={() => onMove(1)}><ArrowDown className="size-4" /></Button>
  </div>;
}
