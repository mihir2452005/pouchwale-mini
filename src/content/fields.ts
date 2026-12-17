/**
 * Field types for editable website content. Each field carries its admin label and its default (today's wording).
 *  - text      one line
 *  - textarea  several lines; in policies and answers a blank line starts a new paragraph,
 *              "- " starts a bullet, [words](link) makes a link, and {email} {phone} {company} {address}
 *              {days} {tolerance} {quantities} fill in the live company and catalog details
 *  - lines     a list, one item per line
 *  - image     an uploaded image (empty = the built-in file)
 *  - items     a repeating group (FAQ questions, steps, policy sections) with its own text/textarea/lines fields
 */
type Base = { label: string; help?: string };
export type TextField = Base & { type: "text"; default: string };
export type TextareaField = Base & { type: "textarea"; default: string };
export type LinesField = Base & { type: "lines"; default: string[] };
export type ImageField = Base & { type: "image"; default: string | null; fallback: string };
export type ItemSubField = TextField | TextareaField | LinesField;
export type ItemsField<S extends Record<string, ItemSubField> = Record<string, ItemSubField>> = Base & {
  type: "items"; fields: S; default: { [K in keyof S]: FieldValue<S[K]> }[]; itemLabel: string; fixedCount?: boolean;
};
export type Field = TextField | TextareaField | LinesField | ImageField | ItemsField;

export type FieldValue<F> =
  F extends TextField | TextareaField ? string :
  F extends LinesField ? string[] :
  F extends ImageField ? string | null :
  F extends ItemsField<infer S> ? { [K in keyof S]: FieldValue<S[K]> }[] :
  never;

export type Section = { label: string; description?: string; fields: Record<string, Field> };
export type SectionValues<S extends Section> = { [K in keyof S["fields"]]: FieldValue<S["fields"][K]> };

export const text = (label: string, def: string, help?: string): TextField => ({ type: "text", label, default: def, help });
export const textarea = (label: string, def: string, help?: string): TextareaField => ({ type: "textarea", label, default: def, help });
export const lines = (label: string, def: string[], help?: string): LinesField => ({ type: "lines", label, default: def, help });
export const image = (label: string, fallback: string, help?: string): ImageField => ({ type: "image", label, default: null, fallback, help });
export const items = <S extends Record<string, ItemSubField>>(
  label: string, itemLabel: string, fields: S, def: { [K in keyof S]: FieldValue<S[K]> }[], opts: { help?: string; fixedCount?: boolean } = {},
): ItemsField<S> => ({ type: "items", label, itemLabel, fields, default: def, ...opts });
