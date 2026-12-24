/**
 * Field types for editable website content. Each field carries its admin label and its default (today's wording).
 *  - text      one line
 *  - textarea  several lines; in policies and answers a blank line starts a new paragraph,
 *              "- " starts a bullet, [words](link) makes a link, and {company} {address}
 *              {days} {tolerance} {quantities} fill in the live company and catalog details
 *  - lines     a list, one item per line
 *  - image     an uploaded image (empty = the built-in file)
 *  - items     a repeating group (FAQ questions, steps, policy sections) with its own text/textarea/lines fields
 *  - color     a colour as #rrggbb (Admin → Visual editor → Colours)
 *  - layout    moves, sizes, turns, colours and hides marked parts of the shop, per screen type (Admin → Visual editor)
 */
import type { LayoutMap } from "./layout";

/** Words the shop shows only in one situation; Admin sets the others apart, so it never looks as if they were on the site. */
export type ShownWhen = "kitPaid" | "kitFree";
type Base = { label: string; help?: string; shownWhen?: ShownWhen };
export type TextField = Base & { type: "text"; default: string };
export type TextareaField = Base & { type: "textarea"; default: string };
export type LinesField = Base & { type: "lines"; default: string[] };
export type ImageField = Base & { type: "image"; default: string | null; fallback: string };
export type ItemSubField = TextField | TextareaField | LinesField;
export type ItemsField<S extends Record<string, ItemSubField> = Record<string, ItemSubField>> = Base & {
  type: "items"; fields: S; default: { [K in keyof S]: FieldValue<S[K]> }[]; itemLabel: string; fixedCount?: boolean;
};
export type ColorField = Base & { type: "color"; default: string };
export type LayoutField = Base & { type: "layout"; default: LayoutMap };
export type Field = TextField | TextareaField | LinesField | ImageField | ItemsField | ColorField | LayoutField;

export type FieldValue<F> =
  F extends TextField | TextareaField | ColorField ? string :
  F extends LayoutField ? LayoutMap :
  F extends LinesField ? string[] :
  F extends ImageField ? string | null :
  F extends ItemsField<infer S> ? { [K in keyof S]: FieldValue<S[K]> }[] :
  never;

export type Section = { label: string; description?: string; fields: Record<string, Field> };
export type SectionValues<S extends Section> = { [K in keyof S["fields"]]: FieldValue<S["fields"][K]> };

/** Marks a field as shown only in one situation. */
export const when = <F extends Field>(shownWhen: ShownWhen, f: F): F => ({ ...f, shownWhen });
/** Whether the shop shows this field with today's prices. */
export const shownNow = (f: { shownWhen?: ShownWhen }, rules: { kitShippingPaise: number }) =>
  !f.shownWhen || (f.shownWhen === "kitPaid") === rules.kitShippingPaise > 0;

export const text = (label: string, def: string, help?: string): TextField => ({ type: "text", label, default: def, help });
export const textarea = (label: string, def: string, help?: string): TextareaField => ({ type: "textarea", label, default: def, help });
export const lines = (label: string, def: string[], help?: string): LinesField => ({ type: "lines", label, default: def, help });
export const image = (label: string, fallback: string, help?: string): ImageField => ({ type: "image", label, default: null, fallback, help });
export const items = <S extends Record<string, ItemSubField>>(
  label: string, itemLabel: string, fields: S, def: { [K in keyof S]: FieldValue<S[K]> }[], opts: { help?: string; fixedCount?: boolean } = {},
): ItemsField<S> => ({ type: "items", label, itemLabel, fields, default: def, ...opts });
export const color = (label: string, def: string, help?: string): ColorField => ({ type: "color", label, default: def, help });
export const layout = (label: string, help?: string): LayoutField => ({ type: "layout", label, default: {}, help });
