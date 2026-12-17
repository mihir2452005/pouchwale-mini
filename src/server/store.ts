import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "./db";
import { shortRef } from "./crypto";
import { ConfigSchema, priceFor } from "@/lib/pricing";
import { getCatalog } from "./site";
import { withHelpers } from "@/lib/catalog";
import type { FunnelEvent, OrderItem } from "./db/schema";

/** Storefront writes: customers, orders, call-backs and anonymous funnel events. */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Finds the customer by mobile or creates them; keeps the newest name and bumps their last activity. */
async function upsertCustomer(tx: Tx, mobile: string, name: string | null, source: "order" | "callback") {
  const [row] = await tx.insert(schema.customers)
    .values({ mobile, name, source })
    .onConflictDoUpdate({
      target: schema.customers.mobile,
      set: { name: sql`coalesce(${name}, ${schema.customers.name})`, lastActivityAt: sql`now()`, updatedAt: sql`now()` },
    })
    .returning({ id: schema.customers.id });
  return row.id;
}

export const CheckoutSchema = z.object({
  items: z.array(ConfigSchema.extend({ artworkName: z.string().max(200).optional() })).min(1).max(20),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  name: z.string().trim().min(2).max(160),
  address: z.string().trim().min(10).max(600),
  pincode: z.string().regex(/^\d{6}$/),
  acks: z.object({ shade: z.literal(true), tolerance: z.literal(true), extras: z.literal(true), cancellation: z.literal(true) }),
});

/** Re-prices every line on the server, then stores the customer, the order and its first status event in one transaction. */
export async function createOrder(input: z.infer<typeof CheckoutSchema>) {
  const catalog = withHelpers(await getCatalog());
  const lines: OrderItem[] = [];
  for (const it of input.items) {
    const q = await priceFor(it);
    lines.push({
      product: it.product, finish: it.finish, size: it.size, qty: it.qty, artworkName: it.artworkName ?? null,
      description: catalog.describe(it), perPiece: q.perPiece, subtotal: q.subtotal, gst: q.gst, shipping: q.shipping, total: q.total,
    });
  }
  const sum = (k: "subtotal" | "gst" | "shipping" | "total") => lines.reduce((a, l) => a + l[k], 0);

  return getDb().transaction(async tx => {
    const customerId = await upsertCustomer(tx, input.mobile, input.name, "order");
    // retry on the rare clash of a random order number
    for (let attempt = 0; ; attempt++) {
      const code = shortRef("PWM");
      const inserted = await tx.insert(schema.orders).values({
        code, customerId, items: lines, itemCount: lines.length, pieces: lines.reduce((a, l) => a + l.qty, 0),
        subtotal: sum("subtotal"), gst: sum("gst"), shipping: sum("shipping"), total: sum("total"),
        contactName: input.name, mobile: input.mobile, address: input.address, pincode: input.pincode, acks: input.acks,
      }).onConflictDoNothing({ target: schema.orders.code }).returning();
      if (inserted[0]) {
        await tx.insert(schema.orderEvents).values({ orderId: inserted[0].id, status: "placed", note: "Placed on the website (staging demo, no payment taken)" });
        return inserted[0];
      }
      if (attempt > 5) throw new Error("Could not allocate an order number");
    }
  });
}

export async function createLead(input: { kind: string; name: string; phone: string; topic?: string; message?: string }) {
  return getDb().transaction(async tx => {
    const customerId = await upsertCustomer(tx, input.phone, input.name, "callback");
    for (let attempt = 0; ; attempt++) {
      const ref = shortRef("PWM-CB", 5);
      const [row] = await tx.insert(schema.leads).values({
        ref, kind: input.kind, customerId, name: input.name, phone: input.phone, topic: input.topic ?? null, message: input.message || null,
      }).onConflictDoNothing({ target: schema.leads.ref }).returning();
      if (row) return row;
      if (attempt > 5) throw new Error("Could not allocate a reference");
    }
  });
}

export async function recordEvent(e: { type: FunnelEvent; visitorId: string; path: string; referrer?: string | null; device?: string | null }) {
  await getDb().insert(schema.events).values({ ...e, referrer: e.referrer ?? null, device: e.device ?? null });
}
