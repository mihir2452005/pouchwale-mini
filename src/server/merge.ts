import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "./db";
import { badRequest } from "./errors";
import { flat, mergeFields, unflat } from "@/lib/merge";
import type { Tx } from "./store";

/** What a form showed when it was opened. Missing on a page that was open before this check existed. */
export const Was = z.record(z.string(), z.unknown(), { error: "This page is out of date. Copy what you typed, then reload the page." });

export const OTHERS_KEPT = "Someone else saved changes here meanwhile, and they were kept: reload the page to see them.";

/** mergeFields() for a save: refused when both changed the same field, so nobody's work is lost. */
export function keepOthers(typed: Record<string, unknown>, was: Record<string, unknown>, now: Record<string, unknown>, label: (field: string) => string) {
  const m = mergeFields(typed, was, now);
  if (m.clash.length) {
    const names = [...new Set(m.clash.map(label))];
    throw badRequest(`Someone else changed ${names.slice(0, 3).join(", ")}${names.length > 3 ? " and more" : ""} meanwhile. Copy what you typed, then reload the page.`);
  }
  return m;
}

/**
 * keepOthers() for a form with groups in it, field by field. A secret is never sent to the browser: the form sends what
 * it showed for it ("••••abcd") in `was`, an empty one keeps what is saved, and `now` has what would be shown today.
 */
export function mergeForm<T extends object>(typed: T, was: unknown, now: object, label: (field: string) => string, secrets: readonly string[] = []) {
  const t = flat(typed as Record<string, unknown>), old = flat(Was.parse(was)), saved = flat(now as Record<string, unknown>);
  const fresh = Object.fromEntries(secrets.map(k => [k, t[k] || undefined]));
  for (const k of secrets) t[k] = fresh[k] ?? old[k];
  const only = (all: Record<string, unknown>) => Object.fromEntries(Object.keys(t).map(k => [k, all[k]]));
  const m = keepOthers(t, only(old), only(saved), label);
  return { value: unflat({ ...m.value, ...fresh }) as T, others: m.others };
}

/** Saves of the same settings go one after the other: the second one sees what the first one saved. */
export const oneAtATime = <T>(key: string, work: (tx: Tx) => Promise<T>) => getDb().transaction(async tx => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`settings:${key}`}))`);
  return work(tx);
});
