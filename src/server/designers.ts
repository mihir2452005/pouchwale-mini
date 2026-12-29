import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { can, type Admin } from "./auth";
import { getDb, schema } from "./db";
import { badRequest, forbidden } from "./errors";
import { ARTWORK_PERMS } from "./permissions";
import type { Tx } from "./store";

/**
 * Which designer an order belongs to. The artwork manager chooses one when sending the artwork on, and can choose
 * another later. A designer sees, downloads and uploads only for their own orders; the artwork manager for all.
 * The row that names the designer (order_chats) also holds the chat with the customer (chat.ts); it has no designer yet
 * when the customer wrote first.
 */

const c = schema.orderChats, a = schema.adminUsers;
type Reader = Pick<ReturnType<typeof getDb>, "select">;

const designs = (x: { isSuperadmin: boolean; permissions: string[] | null }) => x.isSuperadmin || !!x.permissions?.includes("artwork.design");

/** Everyone artwork can be given to: logins switched on whose role may design. Those who only design come first. */
export async function designerList(db: Reader = getDb()) {
  const rows = await db.select({ id: a.id, name: a.name, isSuperadmin: a.isSuperadmin, permissions: schema.roles.permissions })
    .from(a).leftJoin(schema.roles, eq(schema.roles.id, a.roleId)).where(eq(a.enabled, true)).orderBy(a.name);
  const only = (x: (typeof rows)[number]) => !x.isSuperadmin && !ARTWORK_PERMS.some(p => x.permissions?.includes(p));
  return rows.filter(designs).sort((x, y) => Number(only(y)) - Number(only(x))).map(x => ({ id: x.id, name: x.name, designerOnly: only(x) }));
}

/** The order's designer, or null. `active`: can still log in and design. */
export async function designerOf(orderId: string, db: Reader = getDb()) {
  const [x] = await db.select({ id: a.id, name: a.name, email: a.email, enabled: a.enabled, isSuperadmin: a.isSuperadmin, permissions: schema.roles.permissions })
    .from(c).innerJoin(a, eq(a.id, c.designerId)).leftJoin(schema.roles, eq(schema.roles.id, a.roleId)).where(eq(c.orderId, orderId)).limit(1);
  return x ? { id: x.id, name: x.name, email: x.email, active: x.enabled && designs(x) } : null;
}

/** Gives the order to this designer. The new one starts with the old messages, and is emailed about any still unread. */
export async function assignDesigner(tx: Tx, orderId: string, designerId: string, admin: Admin) {
  const chosen = (await designerList(tx)).find(d => d.id === designerId);
  if (!chosen) throw badRequest("This designer can’t be chosen any more. Reload the page.");
  const before = await designerOf(orderId, tx);
  if (before?.id !== designerId) {
    const now = { designerId, assignedBy: admin.id, assignedAt: new Date(), designerMailed: 0, designerMailedAt: null };
    await tx.insert(c).values({ orderId, ...now }).onConflictDoUpdate({ target: c.orderId, set: now });
  }
  return { name: chosen.name, before: before?.name ?? null, changed: before?.id !== designerId };
}

/** Only sees the orders given to them. */
export const ownOrdersOnly = (admin: Admin) => !can(admin, ARTWORK_PERMS);

/** May work on this order's artwork and join its chat: the artwork manager on any, a designer on their own. */
export async function worksOn(admin: Admin, orderId: string) {
  if (!ownOrdersOnly(admin)) return true;
  if (!can(admin, "artwork.design")) return false;
  const [mine] = await getDb().select({ id: c.orderId }).from(c).where(and(eq(c.orderId, orderId), eq(c.designerId, admin.id))).limit(1);
  return !!mine;
}

/** The customer wrote or a designer was chosen, so the order has a chat. */
export async function hasChat(orderId: string) {
  return (await getDb().select({ id: c.orderId }).from(c).where(eq(c.orderId, orderId)).limit(1)).length > 0;
}

export async function mustWorkOn(admin: Admin, orderId: string) {
  if (!(await worksOn(admin, orderId))) throw forbidden("This order is with another designer.");
}

/** Messages from the customer the designer has not read, for queries on orders. */
export const unreadByDesigner = sql<number>`(select count(*)::int from order_messages m join order_chats rc on rc.order_id = m.order_id where m.order_id = orders.id and m.from_customer and m.id > rc.designer_read)`;
export const givenTo = (designerId: string) => sql`exists (select 1 from order_chats oc where oc.order_id = orders.id and oc.designer_id = ${designerId})`;
