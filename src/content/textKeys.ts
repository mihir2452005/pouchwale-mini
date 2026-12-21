import { CONTENT, type Content, type ContentKey } from "./registry";
import type { Field, ItemSubField } from "./fields";

/**
 * Every piece of words in the website content, one by one, for Admin → Visual editor:
 *  "hero.copy"              a text or textarea field
 *  "hero.ticker.2"          one line of a lines field (counted from 0)
 *  "sampleKit.kit.0.title"  one field of one item of an items field (or "checkout.x.1.y.0" for a line in an item)
 */
export type TextEntry = { key: string; label: string; value: string; long: boolean };

const isText = (f: Field | ItemSubField) => f.type === "text" || f.type === "textarea";

export function textEntries(content: Content): TextEntry[] {
  const out: TextEntry[] = [];
  for (const [s, section] of Object.entries(CONTENT) as [ContentKey, (typeof CONTENT)[ContentKey]][]) {
    const values = content[s] as Record<string, unknown>;
    for (const [k, f] of Object.entries(section.fields) as [string, Field][]) {
      const v = values[k];
      const base = `${section.label}: ${f.label}`;
      if (isText(f) && typeof v === "string") out.push({ key: `${s}.${k}`, label: base, value: v, long: f.type === "textarea" });
      else if (f.type === "lines" && Array.isArray(v)) v.forEach((line, i) => typeof line === "string" && out.push({ key: `${s}.${k}.${i}`, label: `${base} (line ${i + 1})`, value: line, long: false }));
      else if (f.type === "items" && Array.isArray(v)) {
        v.forEach((item: Record<string, unknown>, i) => {
          for (const [sk, sf] of Object.entries(f.fields)) {
            const sv = item?.[sk];
            const label = `${base}, ${f.itemLabel.toLowerCase()} ${i + 1}: ${sf.label}`;
            if (isText(sf) && typeof sv === "string") out.push({ key: `${s}.${k}.${i}.${sk}`, label, value: sv, long: sf.type === "textarea" });
            else if (sf.type === "lines" && Array.isArray(sv)) sv.forEach((line, j) => typeof line === "string" && out.push({ key: `${s}.${k}.${i}.${sk}.${j}`, label: `${label} (line ${j + 1})`, value: line, long: false }));
          }
        });
      }
    }
  }
  return out;
}

export const TEXT_KEY = /^[a-z][a-zA-Z0-9]*\.[a-zA-Z0-9]+(\.\d{1,3}(\.[a-zA-Z0-9]+(\.\d{1,3})?)?)?$/;
const index = (p: string | undefined, arr: unknown) => (p !== undefined && /^\d+$/.test(p) && Array.isArray(arr) && Number(p) < arr.length ? Number(p) : -1);

/**
 * The section's values with the words at `key` (see above) replaced; null when the key names no words that exist.
 * Only changes words: never adds or removes lines or items.
 */
export function setTextAt(values: Record<string, unknown>, key: string, value: string): { section: ContentKey; values: Record<string, unknown> } | null {
  if (!TEXT_KEY.test(key)) return null;
  const [s, k, a, sk, b] = key.split(".");
  const section = (CONTENT as Record<string, { fields: Record<string, Field> }>)[s];
  const f = section?.fields[k];
  if (!f) return null;
  const v = values[k];
  if (a === undefined) return isText(f) ? { section: s as ContentKey, values: { ...values, [k]: value } } : null;
  const i = index(a, v);
  if (i < 0) return null;
  if (f.type === "lines" && sk === undefined) {
    const next = [...(v as string[])];
    next[i] = value;
    return { section: s as ContentKey, values: { ...values, [k]: next } };
  }
  if (f.type !== "items" || sk === undefined) return null;
  const sf = f.fields[sk];
  if (!sf) return null;
  const items = (v as Record<string, unknown>[]).map(it => ({ ...it }));
  if (b === undefined) {
    if (!isText(sf)) return null;
    items[i][sk] = value;
  } else {
    const j = index(b, items[i][sk]);
    if (sf.type !== "lines" || j < 0) return null;
    const next = [...(items[i][sk] as string[])];
    next[j] = value;
    items[i][sk] = next;
  }
  return { section: s as ContentKey, values: { ...values, [k]: items } };
}
