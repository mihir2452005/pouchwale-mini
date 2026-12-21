import { z } from "zod";
import type { Field, ItemSubField } from "./fields";
import { CONTENT, defaultContent, type Content, type ContentKey } from "./registry";
import { ColorSchema, LayoutSchema } from "./layout";

const MAX_TEXT = 5000;
const subSchema = (f: ItemSubField) =>
  f.type === "lines" ? z.array(z.string().max(300)).max(50) : z.string().max(f.type === "text" ? 300 : MAX_TEXT);

export function fieldSchema(f: Field): z.ZodType {
  switch (f.type) {
    case "text": return z.string().max(300);
    case "textarea": return z.string().max(MAX_TEXT);
    case "lines": return z.array(z.string().trim().max(300)).max(100);
    case "image": return z.string().uuid().nullable();
    case "color": return ColorSchema;
    case "layout": return LayoutSchema;
    case "items": {
      const shape = Object.fromEntries(Object.entries(f.fields).map(([k, sf]) => [k, subSchema(sf)]));
      const list = z.array(z.object(shape)).max(100);
      return f.fixedCount ? list.length(f.default.length) : list;
    }
  }
}

export const isContentKey = (k: string): k is ContentKey => Object.hasOwn(CONTENT, k);

/** Validates what an admin submits for one section. Unknown fields are dropped. */
export function parseSection(key: ContentKey, input: unknown) {
  const fields = CONTENT[key].fields as Record<string, Field>;
  const shape = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, fieldSchema(f)]));
  return z.object(shape).partial().parse(input) as Record<string, unknown>;
}

/** Defaults overlaid with whatever stored overrides still match their field (a bad or old value falls back to the default). */
export function mergeContent(stored: Record<string, unknown>): Content {
  const out = defaultContent() as unknown as Record<string, Record<string, unknown>>;
  for (const [key, section] of Object.entries(CONTENT)) {
    const saved = stored[key];
    if (!saved || typeof saved !== "object") continue;
    for (const [name, f] of Object.entries(section.fields as Record<string, Field>)) {
      const v = (saved as Record<string, unknown>)[name];
      if (v !== undefined && fieldSchema(f).safeParse(v).success) out[key][name] = v;
    }
  }
  return out as unknown as Content;
}
