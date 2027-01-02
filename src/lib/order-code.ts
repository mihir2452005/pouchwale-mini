/**
 * The codes customers see: the order number (ORD-0001) and the sample kit number (DG-KIT-0001). Each counts on by itself
 * and follows the format set in Admin → Codes. Shared by the screen (preview) and the server.
 */
export type CodeKind = "order" | "kit";
export type CodeFormat = {
  /** the code, with details in curly braces, e.g. "ORD-{number}" */
  format: string;
  /** the number is filled up with zeros to this many digits */
  digits: number;
  /** the number the next one gets */
  next: number;
};
export const DEFAULT_CODES: Record<CodeKind, CodeFormat> = {
  order: { format: "ORD-{number}", digits: 4, next: 1 },
  kit: { format: "DG-KIT-{number}", digits: 4, next: 1 },
};
export const ORDER_CODE_DETAILS = { number: "Running number", yy: "Year (27)", mm: "Month (01)" } as const;

/** What an order or sample kit code can look like, in any format. PWM-482913 and PWM-KIT-12345 are from before the series. */
export const ORDER_CODE = /^[A-Z][A-Z0-9-]{2,39}$/i;

/** Always in capitals: a code is looked up that way, however it was typed. */
export function makeCode(f: Pick<CodeFormat, "format" | "digits">, number: number, at: Date) {
  const day = new Date(at.getTime() + 5.5 * 3600e3).toISOString(); // the date in India
  const values: Record<string, string> = { number: String(number).padStart(f.digits, "0"), yy: day.slice(2, 4), mm: day.slice(5, 7) };
  return f.format.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "").toUpperCase();
}

/** What is wrong with a format, or null. */
export function codeProblem(f: CodeFormat): string | null {
  const used = [...f.format.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]);
  const unknown = used.find(k => !Object.hasOwn(ORDER_CODE_DETAILS, k));
  if (unknown !== undefined) return `{${unknown}} can't be used in this code. Pick a detail from the buttons.`;
  if (used.filter(k => k === "number").length !== 1) return "Use {number} once: it is what makes every code different.";
  // the code is part of web addresses and of what customers type
  if (!/^[A-Za-z0-9-]*$/.test(f.format.replace(/\{\w+\}/g, ""))) return "Use only letters, digits and - around the details, without spaces.";
  if (!/^[A-Za-z]/.test(f.format)) return "Start with a letter, for example ORD-{number}.";
  if (/^pay-/i.test(f.format)) return "PAY- is already used for extra payment codes. Start with something else.";
  if (f.format.length > 30) return "Make the format shorter.";
  if (!Number.isInteger(f.digits) || f.digits < 1 || f.digits > 8) return "Use 1 to 8 digits.";
  if (!Number.isInteger(f.next) || f.next < 1 || f.next > 99_999_999) return "The next number must be between 1 and 99999999.";
  if (!ORDER_CODE.test(makeCode(f, f.next, new Date()))) return "Make the code at least 3 characters long.";
  return null;
}
