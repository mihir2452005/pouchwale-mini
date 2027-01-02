import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { fullQuantities } from "@/lib/capacity";
import { indiaDay } from "@/lib/pipeline";
import { audit } from "./audit";
import type { Admin } from "./auth";
import { bridged } from "./bridge";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { oneAtATime } from "./merge";
import { getPricing, pricingForOrder } from "./site";
import { viaV1 } from "./v1-client";

/**
 * Admin → Prices & sizes → Machine capacity: how many pouches the machines make in a day. Once the orders of today (the
 * day in India) leave less room than a quantity needs, the shop closes that quantity until midnight.
 */

const KEY = "machine-capacity";
export const CapacityInput = z.number("Enter a whole number of pouches.").int("Enter a whole number of pouches.")
  .min(1, "The capacity is at least 1 pouch.").max(100_000_000, "That capacity is too high.").nullable();

type Reader = Pick<ReturnType<typeof getDb>, "select">;
async function getCapacity(db: Reader = getDb()) {
  const s = schema.settings;
  const [row] = await db.select({ value: s.value }).from(s).where(eq(s.key, KEY)).limit(1);
  return (row?.value as { perDay: number | null } | undefined)?.perDay ?? null;
}

/** Pouches ordered today: paid orders by when they were paid, demo orders by when they were placed; cancelled ones make room again. */
async function orderedToday(now = new Date()) {
  const o = schema.orders, today = indiaDay(now).toISOString();
  const [row] = await getDb().select({ n: sql<string>`coalesce(sum(${o.pieces}), 0)` }).from(o)
    .where(sql`${o.status} <> 'cancelled' and ((${o.paymentStatus} = 'paid' and ${o.paidAt} >= ${today}) or (${o.paymentStatus} = 'demo_unpaid' and ${o.placedAt} >= ${today}))`);
  return Number(row.n);
}

/** For the admin screen. */
export async function capacityToday() {
  const [perDay, ordered] = await Promise.all([getCapacity(), orderedToday()]);
  return { perDay, ordered };
}

export const saveCapacity = (perDay: number | null, admin: Admin) => oneAtATime(KEY, async tx => {
  const smallest = Math.min(...(await getPricing()).quantities);
  if (perDay !== null && perDay < smallest) throw badRequest(`That would close every quantity. The smallest one you sell is ${smallest.toLocaleString("en-IN")} pouches.`);
  const before = await getCapacity(tx), value = { perDay };
  await tx.insert(schema.settings).values({ key: KEY, value, updatedBy: admin.id })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
  await audit(admin, "capacity.save", undefined, { perDay: before }, value);
});

/** The quantities closed right now, out of those the shop offers. */
export async function fullToday(): Promise<number[]> {
  const perDay = await getCapacity();
  if (!perDay) return [];
  const [{ quantities }, ordered] = await Promise.all([pricingForOrder(), orderedToday()]);
  return fullQuantities(quantities, perDay, ordered);
}

const KEEP_MS = 15_000;
const g = globalThis as unknown as { __pwmFull?: { at: number; list: Promise<number[]> } };

/**
 * The same for every open page (asked every 15 seconds by each). The live website asks v1 once for all its visitors. When
 * it can't be told, the last answer stays (none yet: nothing is shown as full). The order itself is checked again when it is placed.
 */
export async function fullForShop(): Promise<number[]> {
  const ask = bridged() ? () => viaV1<number[]>("fullToday", [], { setCookie: false, timeoutMs: 6_000 }) : hasDatabase() ? fullToday : null;
  if (!ask) return [];
  if (!g.__pwmFull || Date.now() - g.__pwmFull.at > KEEP_MS) {
    const last = g.__pwmFull?.list ?? [];
    g.__pwmFull = { at: Date.now(), list: ask().catch(err => { log("warn", "capacity: could not be read", { err: String(err) }); return last; }) };
  }
  return g.__pwmFull.list;
}
