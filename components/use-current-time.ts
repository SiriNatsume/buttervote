"use client";

import { useSyncExternalStore } from "react";

function createClock(interval: number) {
  let now: number | null = null;
  let stop: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const update = () => {
    now = Date.now();
    listeners.forEach((listener) => listener());
  };
  const refreshWhenVisible = () => {
    if (document.visibilityState === "visible") update();
  };

  return {
    getSnapshot: () => now,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        update();
        const timer = window.setInterval(update, interval);
        window.addEventListener("focus", refreshWhenVisible);
        document.addEventListener("visibilitychange", refreshWhenVisible);
        stop = () => {
          window.clearInterval(timer);
          window.removeEventListener("focus", refreshWhenVisible);
          document.removeEventListener("visibilitychange", refreshWhenVisible);
        };
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = undefined;
          now = null;
        }
      };
    },
  };
}

// Share timers between matches, with the server's time retained during hydration.
const clocks = { 1000: createClock(1000), 30000: createClock(30000) };

export function useCurrentTime(referenceNow: number | null, interval: 1000 | 30000) {
  const clock = clocks[interval];
  const now = useSyncExternalStore(clock.subscribe, clock.getSnapshot, () => referenceNow);
  return now ?? referenceNow;
}
