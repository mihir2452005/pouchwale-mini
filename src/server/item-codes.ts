import "server-only";
import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, ne, notExists, notInArray, or, sql } from "drizzle-orm";
import { linePieces } from "@/lib/catalog";
import { poNumber } from "@/lib/production";
import { DEFAULT_ITEM_CODE, itemCodeProblem, makeItemCode, type ItemCodeFormat } from "@/lib/item-code";
import { designsOf } from "./artwork";
import { getDb, schema } from "./db";
import { badRequest } from "./errors";
import { OTHERS_KEPT, mergeForm } from "./merge";
import { codeLike, hasCode } from "./order-code";
import type { Tx } from "./store";

/**
 * Item codes and purchase orders. Every variant gets the next item code when the customer approves its artwork
 * (src/server/production.ts, which also makes its production order). Orders approved before that keep the codes they
 * got when they came in, and one PO for the whole order, entered by hand in Admin → Production orders.
 */

const KEY = "item_codes";
type Order = typeof schema.orders.$inferSelect;
type Items = Order["items"];

const settle = (v: unknown): ItemCodeFormat => ({ ...DEFAULT_ITEM_CODE, ...(v as Partial<ItemCodeFormat> | undefined) });

/** The saved format, locked until the transaction ends: two orders at the same moment get their numbers one after the other. */
async function lockFormat(tx: Tx) {
  await tx.insert(schema.settings).values({ key: KEY, value: DEFAULT_ITEM_CODE }).onConflictDoNothing();
  const [row] = await tx.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).for("update");
  return settle(row.value);
}

/**
 * Gives each variant of the order its code, or only the one in `slot` (its artwork was just approved: a code given
 * when the order came in, the old way, is replaced). An order that has codes keeps them. The caller holds the order's row.
 */
export async function assignItemCodes(tx: Tx, order: Pick<Order, "id" | "items">, slot?: number) {
  const c = schema.itemCodes;
  const f = await lockFormat(tx);
  if (slot === undefined) {
    const [has] = await tx.select({ id: c.id }).from(c).where(eq(c.orderId, order.id)).limit(1);
    if (has) return "";
  }
  const now = new Date();
  let next = f.next, last = "";
  for (const d of designsOf(order.items).filter(d => slot === undefined || d.slot === slot)) {
    // a changed format can make a code that was used before (PWM-1 + 23, PWM-12 + 3): that number is skipped
    let code = makeItemCode(f, next, d, now);
    while ((await tx.select({ id: c.id }).from(c).where(or(eq(c.code, code), eq(c.number, next))).limit(1)).length) code = makeItemCode(f, ++next, d, now);
    await tx.insert(c).values({ orderId: order.id, slot: d.slot, number: next, code })
      .onConflictDoUpdate({ target: [c.orderId, c.slot], set: { number: next, code, createdAt: now } });
    last = code;
    next++;
  }
  await tx.update(schema.settings).set({ value: { ...f, next }, updatedAt: now }).where(eq(schema.settings.key, KEY));
  return last;
}

/* ---------- reading ---------- */

export async function itemCodesByOrder(orderIds: string[]) {
  const c = schema.itemCodes, out = new Map<string, Map<number, string>>();
  if (!orderIds.length) return out;
  const rows = await getDb().select({ orderId: c.orderId, slot: c.slot, code: c.code }).from(c).where(inArray(c.orderId, orderIds));
  for (const r of rows) out.set(r.orderId, (out.get(r.orderId) ?? new Map()).set(r.slot, r.code));
  return out;
}

/** The production orders of these orders (one per approved variant), in variant order. */
export async function posByOrder(orderIds: string[]) {
  const j = schema.productionJobs, out = new Map<string, { number: string; date: string | null }[]>();
  if (!orderIds.length) return out;
  const rows = await getDb().select({ orderId: j.orderId, poYear: j.poYear, poSeq: j.poSeq, poDate: j.poDate }).from(j).where(and(inArray(j.orderId, orderIds), isNotNull(j.poSeq))).orderBy(asc(j.slot));
  for (const r of rows) out.set(r.orderId, [...(out.get(r.orderId) ?? []), { number: poNumber(r)!, date: r.poDate }]);
  return out;
}

export type CodedItem = { slot: number; line: number; code: string | null; label: string; dims: string | null; pouches: number };

/** Every variant of an order with its code, e.g. "Stand-Up · Medium · Matte · 1,000 pouches (variant 1 of 2)". No prices. */
export function codedItems(items: Items, codes: Map<number, string> | undefined): CodedItem[] {
  return designsOf(items).map(d => {
    const it = items[d.line];
    const name = it?.description.replace(/ [·×] \d+ (designs?|variants?)$/, "") ?? "";
    return {
      slot: d.slot, line: d.line, code: codes?.get(d.slot) ?? null, label: d.of > 1 ? `${name} (variant ${d.variant} of ${d.of})` : name,
      dims: it?.dims ? `H ${it.dims.h} × W ${it.dims.w} mm, gusset ${it.dims.g} mm` : null, pouches: it ? Math.round(linePieces(it) / d.of) : 0,
    };
  });
}

export const codedItemsOf = async (o: Pick<Order, "id" | "items">) => codedItems(o.items, (await itemCodesByOrder([o.id])).get(o.id));

/* ---------- Admin → Item codes ---------- */

export async function getItemCodeView() {
  const c = schema.itemCodes, o = schema.orders, db = getDb();
  const [[row], recent, [{ last }]] = await Promise.all([
    db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).limit(1),
    db.select({ code: c.code, slot: c.slot, at: c.createdAt, order: o.code, items: o.items }).from(c).innerJoin(o, eq(o.id, c.orderId)).orderBy(desc(c.number)).limit(20),
    db.select({ last: sql<number>`coalesce(max(${c.number}), 0)::int` }).from(c),
  ]);
  return {
    format: settle(row?.value), last,
    recent: recent.map(r => ({ code: r.code, at: r.at, order: r.order, label: codedItems(r.items, undefined).find(d => d.slot === r.slot)?.label ?? "" })),
  };
}

const FORMAT_LABEL: Record<string, string> = { format: "the format", digits: "the digits", next: "the next number" };

/** `was`: what the form showed when it was opened. A part someone else saved meanwhile is kept. */
export async function saveItemCodeFormat(typed: ItemCodeFormat, was: unknown, adminId: string) {
  return getDb().transaction(async tx => {
    const before = await lockFormat(tx);
    const { value: input, others } = mergeForm(typed, was, before, k => FORMAT_LABEL[k] ?? k);
    const problem = itemCodeProblem(input);
    if (problem) throw badRequest(problem);
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${schema.itemCodes.number}), 0)::int` }).from(schema.itemCodes);
    if (input.next <= last) throw badRequest(`Number ${last} is already used, so the next one must be ${last + 1} or higher. Reload the page if an order just came in.`);
    await tx.update(schema.settings).set({ value: input, updatedBy: adminId, updatedAt: new Date() }).where(eq(schema.settings.key, KEY));
    return { before, after: input, ...(others && { note: OTHERS_KEPT }) };
  });
}

/* ---------- Admin → Production orders: the orders from before every variant got its own ---------- */

export const PO_TABS = ["todo", "done"] as const;
export type PoTab = (typeof PO_TABS)[number];

const o = schema.orders;
// only orders approved before every variant got its own PO (they have no jobs); one not approved yet gets its PO by itself
const oldWay = () => and(notInArray(o.status, ["placed", "artwork_pending"]), notExists(getDb().select({ id: schema.productionJobs.id }).from(schema.productionJobs).where(eq(schema.productionJobs.orderId, o.id))))!;
const coded = () => exists(getDb().select({ id: schema.itemCodes.id }).from(schema.itemCodes).where(eq(schema.itemCodes.orderId, o.id)));
const inTab = (t: PoTab) => (t === "todo" ? and(isNull(o.poNumber), ne(o.status, "cancelled"), coded(), oldWay())! : isNotNull(o.poNumber));

/** Orders waiting for a PO (oldest first), or with one. Only what a PO needs: no prices, phone numbers or addresses. */
export async function listPoOrders(p: { tab: PoTab; q?: string; limit: number; offset: number }) {
  const db = getDb(), c = schema.itemCodes;
  const like = p.q ? `%${p.q.replace(/[%_\\]/g, m => "\\" + m)}%` : null;
  const found = like ? or(codeLike(like), ilike(o.contactName, like), ilike(o.poNumber, like),
    exists(db.select({ id: c.id }).from(c).where(and(eq(c.orderId, o.id), ilike(c.code, like))))) : undefined;
  const count = async (t: PoTab) => (await db.select({ n: sql<number>`count(*)::int` }).from(o).where(and(inTab(t), found)))[0].n;
  const [rows, todo, done] = await Promise.all([
    db.select({ id: o.id, code: o.code, name: o.contactName, items: o.items, pieces: o.pieces, status: o.status, placedAt: o.placedAt, poNumber: o.poNumber, poDate: o.poDate })
      .from(o).where(and(inTab(p.tab), found)).orderBy(p.tab === "todo" ? asc(o.placedAt) : desc(o.poSavedAt), desc(o.id)).limit(p.limit).offset(p.offset),
    count("todo"), count("done"),
  ]);
  const codes = await itemCodesByOrder(rows.map(r => r.id));
  return { rows: rows.map(({ items, ...r }) => ({ ...r, designs: codedItems(items, codes.get(r.id)) })), counts: { todo, done } };
}

export async function poWaitingCount() {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(o).where(inTab("todo"));
  return n;
}

/** Today in India, YYYY-MM-DD: the date a new PO starts with. */
export const indiaToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export type PoView = { number: string; date: string; note: string; savedAt: Date | null; savedBy: string | null };

/** The PO of an order as the screens show it. */
export async function poOf(order: Pick<Order, "poNumber" | "poDate" | "poNote" | "poSavedAt" | "poSavedBy">): Promise<PoView> {
  const a = schema.adminUsers;
  const [by] = order.poSavedBy ? await getDb().select({ name: a.name }).from(a).where(eq(a.id, order.poSavedBy)).limit(1) : [];
  return { number: order.poNumber ?? "", date: order.poDate ?? "", note: order.poNote, savedAt: order.poSavedAt, savedBy: by?.name ?? null };
}

/** One order for the Purchase orders screen: again without prices, payments, phone or address. */
export async function poOrder(code: string) {
  const [r] = await getDb().select({
    id: o.id, code: o.code, name: o.contactName, items: o.items, pieces: o.pieces, status: o.status, paymentStatus: o.paymentStatus, placedAt: o.placedAt, dispatchDueAt: o.dispatchDueAt,
    poNumber: o.poNumber, poDate: o.poDate, poNote: o.poNote, poSavedAt: o.poSavedAt, poSavedBy: o.poSavedBy,
  }).from(o).where(hasCode(code)).limit(1);
  if (!r) return null;
  const { items, ...rest } = r;
  return { ...rest, designs: await codedItemsOf({ id: r.id, items }), po: await poOf(r) };
}
