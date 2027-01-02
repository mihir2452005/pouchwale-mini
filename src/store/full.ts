"use client";

import { useSyncExternalStore } from "react";

/** The quantities whose machine time is booked for today, as last told by our server (SiteUpdates asks every 15 seconds). */
const NONE: number[] = [];
let full = NONE;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function setFull(next: number[]) {
  if (next.join() === full.join()) return;
  full = next;
  listeners.forEach(l => l());
}
export const useFull = () => useSyncExternalStore(subscribe, () => full, () => NONE);
