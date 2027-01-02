import "server-only";
import { eq, ilike, or, sql } from "drizzle-orm";
import { orderCode } from "@/lib/order-code";
import { schema } from "./db";
import type { Tx } from "./store";

const o = schema.orders;

/** The order with this number, or with this number from before the ORD series (an old link, email or browser). */
export const hasCode = (code: string) => or(eq(o.code, code.toUpperCase()), eq(o.oldCode, code.toUpperCase()))!;
/** The same for the search boxes in Admin, with the text already made into a pattern. */
export const codeLike = (pattern: string) => or(ilike(o.code, pattern), ilike(o.oldCode, pattern))!;

/**
 * The next number of the series. Other new orders wait here until this transaction ends, so two orders at the same
 * moment never get the same number, and one that fails leaves no gap.
 */
export async function nextOrderCode(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(727005)`);
  const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(substring(${o.code} from '^ORD-([0-9]+)$')::int), 0)` }).from(o);
  return orderCode(last + 1);
}
