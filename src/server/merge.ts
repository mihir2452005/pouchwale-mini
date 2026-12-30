import "server-only";
import { z } from "zod";
import { badRequest } from "./errors";
import { mergeFields } from "@/lib/merge";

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
