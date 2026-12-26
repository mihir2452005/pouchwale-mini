"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

/**
 * Carries what the customer has entered across an automatic page reload (see components/layout/SiteUpdates.tsx): the
 * design being made, the checkout and sample kit forms, the mobile check and the scroll position. Written to this tab's
 * sessionStorage just before the reload, and read once and wiped the moment the new page starts.
 */
const KEY = "pwm-keep";
const MAX_AGE_MS = 5 * 60_000;

const savers = new Map<string, () => unknown>();
let back: Map<string, unknown> | undefined;

/** What the last page left for this one (empty on an ordinary visit). */
function kept() {
  if (back) return back;
  back = new Map();
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { at: number; path: string; data: Record<string, unknown> }) : null;
    if (saved && Date.now() - saved.at < MAX_AGE_MS && saved.path === location.pathname) back = new Map(Object.entries(saved.data));
  } catch {}
  return back;
}

/** Whether this page was opened by an automatic reload. */
export const afterReload = () => kept().has("page");

/** Reads one kept value, once. */
export function takeKept<T>(key: string): T | undefined {
  const v = kept().get(key) as T | undefined;
  if (key !== "page") kept().delete(key);
  return v;
}

/** Saves everything for the next page. False when the browser refuses (the page is then not reloaded over typed text). */
export function saveAll(page: unknown) {
  try {
    const data: Record<string, unknown> = { page };
    for (const [key, save] of savers) data[key] = save();
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), path: location.pathname, data }));
    return true;
  } catch {
    return false;
  }
}

/** Keeps `value` across an automatic reload; `restore` gets it back once, before the new page is drawn (never an empty form first). */
export function useKeep<T>(key: string, value: () => T, restore: (v: T) => void) {
  const read = useEffectEvent(value), put = useEffectEvent(restore);
  useLayoutEffect(() => {
    const save = () => read();
    savers.set(key, save);
    const v = takeKept<T>(key);
    if (v !== undefined && v !== null) put(v);
    return () => { if (savers.get(key) === save) savers.delete(key); };
  }, [key]);
}

const holds = new Set<object>();
/** While `on` (a payment, an upload, an answer being waited for), the page neither reloads nor changes under the customer. */
export function useHold(on: boolean) {
  const me = useRef<object>({});
  useEffect(() => {
    if (!on) return;
    const token = me.current;
    holds.add(token);
    return () => { holds.delete(token); };
  }, [on]);
}
export const isHeld = () => holds.size > 0;
