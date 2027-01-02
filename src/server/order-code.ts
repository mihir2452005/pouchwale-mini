import "server-only";
import { eq, ilike, or, sql } from "drizzle-orm";
import { DEFAULT_CODES, codeProblem, makeCode, type CodeFormat, type CodeKind } from "@/lib/order-code";
import { getDb, schema } from "./db";
import { badRequest } from "./errors";
import { OTHERS_KEPT, mergeForm } from "./merge";
import type { Tx } from "./store";

const o = schema.orders;

/** The order with this number, or with this number from before the ORD series (an old link, email or browser). */
export const hasCode = (code: string) => or(eq(o.code, code.toUpperCase()), eq(o.oldCode, code.toUpperCase()))!;
/** The same for the search boxes in Admin, with the text already made into a pattern. */
export const codeLike = (pattern: string) => or(ilike(o.code, pattern), ilike(o.oldCode, pattern))!;

/* ---------- giving out order numbers and sample kit numbers, in the format of Admin → Codes ---------- */

const KEY: Record<CodeKind, string> = { order: "order_codes", kit: "kit_codes" };
const settle = (kind: CodeKind, v: unknown): CodeFormat => ({ ...DEFAULT_CODES[kind], ...(v as Partial<CodeFormat>) });

/** Before anything was saved: the series goes on after the last number there is (ORD-0007, then ORD-0008). */
async function firstFormat(db: Pick<Tx, "select">, kind: CodeKind): Promise<CodeFormat> {
  const l = schema.leads, last = (code: typeof o.code | typeof l.ref, shape: string) => sql<number>`coalesce(max(substring(${code} from ${shape})::int), 0)`;
  const [row] = kind === "order" ? await db.select({ last: last(o.code, "^ORD-([0-9]{1,8})$") }).from(o) : await db.select({ last: last(l.ref, "^DG-KIT-([0-9]{1,8})$") }).from(l);
  return { ...DEFAULT_CODES[kind], next: row.last + 1 };
}

/** The saved format, locked until the transaction ends: two customers at the same moment get their numbers one after the other. */
async function lockFormat(tx: Tx, kind: CodeKind) {
  const s = schema.settings;
  const read = () => tx.select({ value: s.value }).from(s).where(eq(s.key, KEY[kind])).for("update");
  let [row] = await read();
  if (!row) {
    await tx.insert(s).values({ key: KEY[kind], value: await firstFormat(tx, kind) }).onConflictDoNothing();
    [row] = await read();
  }
  return settle(kind, row.value);
}

async function isUsed(tx: Tx, kind: CodeKind, code: string) {
  const l = schema.leads;
  const rows = kind === "order" ? await tx.select({ id: o.id }).from(o).where(hasCode(code)).limit(1) : await tx.select({ id: l.id }).from(l).where(eq(l.ref, code)).limit(1);
  return rows.length > 0;
}

/** The next code. Part of the transaction that saves the order or request: if that fails, the number is free again. */
export async function takeCode(tx: Tx, kind: CodeKind) {
  const f = await lockFormat(tx, kind), now = new Date();
  let next = f.next;
  // a changed format can make a code that was given before: that number is skipped
  while (await isUsed(tx, kind, makeCode(f, next, now))) next++;
  await tx.update(schema.settings).set({ value: { ...f, next: next + 1 }, updatedAt: now }).where(eq(schema.settings.key, KEY[kind]));
  return makeCode(f, next, now);
}

export async function getCodeFormats(): Promise<Record<CodeKind, CodeFormat>> {
  const db = getDb(), s = schema.settings;
  const read = async (kind: CodeKind) => {
    const [row] = await db.select({ value: s.value }).from(s).where(eq(s.key, KEY[kind])).limit(1);
    return row ? settle(kind, row.value) : firstFormat(db, kind);
  };
  const [order, kit] = await Promise.all([read("order"), read("kit")]);
  return { order, kit };
}

const FORMAT_LABEL: Record<string, string> = { format: "the format", digits: "the digits", next: "the next number" };

/** `was`: what the form showed when it was opened. A part someone else saved meanwhile is kept. */
export async function saveCodeFormat(kind: CodeKind, typed: CodeFormat, was: unknown, adminId: string) {
  return getDb().transaction(async tx => {
    // always in the same order, so two saves can't wait for each other
    const order = await lockFormat(tx, "order"), kit = await lockFormat(tx, "kit");
    const [before, other] = kind === "order" ? [order, kit] : [kit, order];
    const { value, others } = mergeForm(typed, was, before, k => FORMAT_LABEL[k] ?? k);
    const input = { ...value, format: value.format.replace(/\{\w+\}|[^{]+/g, t => (t.startsWith("{") ? t : t.toUpperCase())) };
    const problem = codeProblem(input);
    if (problem) throw badRequest(problem);
    if (input.format === other.format) throw badRequest("Orders and sample kits need different formats, so nobody mixes them up.");
    const first = makeCode(input, input.next, new Date());
    if (await isUsed(tx, kind, first)) throw badRequest(`${first} is already used. Type a higher next number.`);
    await tx.update(schema.settings).set({ value: input, updatedBy: adminId, updatedAt: new Date() }).where(eq(schema.settings.key, KEY[kind]));
    return { before, after: input, ...(others && { note: OTHERS_KEPT }) };
  });
}
