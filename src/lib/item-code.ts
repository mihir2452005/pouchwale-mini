import type { FinishId, ProductId, SizeId } from "./catalog";

/**
 * Item codes: every variant of an order gets its own when the customer approves it, e.g. DG 1001 and DG 1002. The number counts on from order to
 * order and never starts again; the rest of the code follows the format set in Admin → Item codes. Shared by the
 * screen (preview) and the server.
 */
export type ItemCodeFormat = {
  /** the code, with details in curly braces, e.g. "DG {number}" */
  format: string;
  /** the number is filled up with zeros to this many digits */
  digits: number;
  /** the number the next variant gets */
  next: number;
};
export const DEFAULT_ITEM_CODE: ItemCodeFormat = { format: "DG {number}", digits: 4, next: 1001 };
export const MAX_DIGITS = 8;

export const CODE_DETAILS = {
  number: "Running number", yy: "Year (26)", mm: "Month (12)", type: "Pouch type (SU or SUZ)", size: "Size (S, M or L)", finish: "Finish (MT or GL)",
} as const;

const TYPE: Record<ProductId, string> = { standup: "SU", "standup-zipper": "SUZ" };
const FINISH: Record<FinishId, string> = { matte: "MT", gloss: "GL" };
export type CodedDesign = { product: ProductId | string; size: SizeId | string; finish: FinishId | string };
export const SAMPLE_DESIGN: CodedDesign = { product: "standup", size: "m", finish: "matte" };

export function makeItemCode(f: Pick<ItemCodeFormat, "format" | "digits">, number: number, d: CodedDesign, at: Date) {
  const day = new Date(at.getTime() + 5.5 * 3600e3).toISOString(); // the date in India
  const values: Record<string, string> = {
    number: String(number).padStart(f.digits, "0"), yy: day.slice(2, 4), mm: day.slice(5, 7),
    type: TYPE[d.product as ProductId] ?? d.product.toUpperCase(), size: d.size.toUpperCase(), finish: FINISH[d.finish as FinishId] ?? d.finish.toUpperCase(),
  };
  return f.format.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
}

/** What is wrong with a format, or null. */
export function itemCodeProblem(f: ItemCodeFormat): string | null {
  const used = [...f.format.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]);
  const unknown = used.find(k => !Object.hasOwn(CODE_DETAILS, k));
  if (unknown !== undefined) return `{${unknown}} can't be used in an item code. Pick a detail from the buttons.`;
  if (used.filter(k => k === "number").length !== 1) return "Use {number} once: it is what makes every code different.";
  if (!/^[A-Za-z0-9 /_.-]*$/.test(f.format.replace(/\{\w+\}/g, ""))) return "Use only letters, digits, spaces and - / _ . around the details.";
  if (f.format.length > 60) return "Make the format shorter.";
  if (!Number.isInteger(f.digits) || f.digits < 1 || f.digits > MAX_DIGITS) return `Use 1 to ${MAX_DIGITS} digits.`;
  if (!Number.isInteger(f.next) || f.next < 1 || f.next > 99_999_999) return "The next number must be between 1 and 99999999.";
  return null;
}

/** "DG 1001, DG 1002", or "DG 1001 to DG 1009" when there are many. */
export const shortCodes = (codes: string[]) => (codes.length > 3 ? `${codes[0]} to ${codes[codes.length - 1]}` : codes.join(", "));
