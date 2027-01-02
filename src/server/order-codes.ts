import "server-only";
import { eq } from "drizzle-orm";
import { DEFAULT_CODES, codeProblem, makeCode, type CodeFormat, type CodeKind } from "@/lib/order-code";
import { getDb, schema } from "./db";
import { badRequest } from "./errors";
import { OTHERS_KEPT, mergeForm } from "./merge";
import type { Tx } from "./store";

/** Order numbers and sample kit numbers, in the format of Admin → Codes. Codes already given never change. */

const KEY: Record<CodeKind, string> = { order: "order_codes", kit: "kit_codes" };
const settle = (kind: CodeKind, v: unknown): CodeFormat => ({ ...DEFAULT_CODES[kind], ...(v as Partial<CodeFormat> | undefined) });

/** The saved format, locked until the transaction ends: two customers at the same moment get their numbers one after the other. */
async function lockFormat(tx: Tx, kind: CodeKind) {
  const s = schema.settings;
  await tx.insert(s).values({ key: KEY[kind], value: DEFAULT_CODES[kind] }).onConflictDoNothing();
  const [row] = await tx.select({ value: s.value }).from(s).where(eq(s.key, KEY[kind])).for("update");
  return settle(kind, row.value);
}

async function isUsed(tx: Tx, kind: CodeKind, code: string) {
  const { orders: o, leads: l } = schema;
  const rows = kind === "order" ? await tx.select({ id: o.id }).from(o).where(eq(o.code, code)).limit(1) : await tx.select({ id: l.id }).from(l).where(eq(l.ref, code)).limit(1);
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
  const s = schema.settings;
  const read = async (kind: CodeKind) => settle(kind, (await getDb().select({ value: s.value }).from(s).where(eq(s.key, KEY[kind])).limit(1))[0]?.value);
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
