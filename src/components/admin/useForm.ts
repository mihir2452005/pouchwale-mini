"use client";

import { useState } from "react";
import { same } from "@/lib/merge";

/**
 * A form over saved settings that two admins may have open at once. `was` is what it started from: a save sends it
 * along, so a field nobody touched here never undoes what someone else saved (see server/merge.ts).
 */
export function useForm<T extends object>(initial: T) {
  const [v, setV] = useState(initial);
  const [was, setWas] = useState(initial);
  // the page loaded again (after a save, or a number moved on): shown at once, except in a field that was typed in
  const revision = JSON.stringify(initial);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) {
    setSeen(revision);
    const pick = (own: T) => Object.fromEntries((Object.keys(initial) as (keyof T)[]).map(k => [k, same(v[k], was[k]) ? initial[k] : own[k]])) as T;
    setV(pick(v)); setWas(pick(was));
  }
  /** After a save of `x`: what was typed counts as saved. The rest may already show something newer, and keeps it. */
  const saved = (x: T) => setWas(now => Object.fromEntries((Object.keys(x) as (keyof T)[]).map(k => [k, same(x[k], was[k]) ? now[k] : x[k]])) as T);
  return { v, setV, was, saved, dirty: !same(v, was) };
}
