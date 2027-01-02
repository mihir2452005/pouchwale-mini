import "server-only";
import { and, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { CHAT_MAX, chatOpen, firstName, type ChatView } from "@/lib/chat";
import { ORDER_CODE } from "@/lib/order-code";
import type { Admin } from "./auth";
import { getCustomerMobile } from "./customer";
import { mailCustomer } from "./customer-mail";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, notFound } from "./errors";
import { designerOf, mustWorkOn } from "./designers";
import { limit } from "./limits";
import { hasCode } from "./order-code";
import { ShopError } from "./messages";
import { rateLimit } from "./rate-limit";
import { adminLink, tellTeam } from "./team-mail";

/**
 * One chat for each order, between its customer and the designer it was given to (designers.ts). The customer can write
 * as soon as the payment is verified, also before a designer is chosen; the artwork manager answers until then. It closes
 * when the order is dispatched or cancelled. The customer has to be signed in with the mobile of the order. The artwork
 * manager can read and join every chat; once there is a designer, only the designer's own reading counts as read. Nobody can delete or change a message: the database refuses it. Text only: print files go through the artwork upload, which checks them.
 */

const c = schema.orderChats, m = schema.orderMessages, o = schema.orders;
/** the newest messages a screen shows */
const SHOWN = 2000;
/** a message unread for this long is emailed to the other side: once, until they have read, or again after a day */
const ALERT_AFTER_MIN = 5;

const Text = z.string().trim().min(1, "Write a message first.").max(CHAT_MAX, `Keep it under ${CHAT_MAX.toLocaleString("en-IN")} characters.`);
/** `read`: the newest message on the reader's screen. `have`: how many messages they already have. */
const Look = z.object({ read: z.number().int().min(0).default(0), have: z.number().int().min(0).default(0) });

type Side = { customer: true } | { customer: false; admin: Admin };

async function view(orderId: string, status: string, side: Side, { read, have }: z.infer<typeof Look>): Promise<ChatView> {
  const db = getDb();
  const mark = side.customer ? c.customerRead : c.designerRead;
  const shown = side.customer ? sql`${m.id} > (select customer_from from order_chats where order_id = ${orderId})` : undefined;
  // read up to what they saw, never past the newest message and never back; the artwork manager reading counts only while there is no designer
  if (read > 0) {
    const upTo = sql`greatest(${mark}, least(${read}, (select coalesce(max(id), 0) from order_messages where order_id = ${orderId})))`;
    await db.update(c).set(side.customer ? { customerRead: upTo } : { designerRead: upTo })
      .where(and(eq(c.orderId, orderId), sql`${mark} < ${read}`, side.customer ? undefined : or(eq(c.designerId, side.admin.id), isNull(c.designerId))));
  }
  const [[n], designer] = await Promise.all([
    db.select({ all: count(m.id), unread: sql<number>`count(*) filter (where ${m.fromCustomer} = ${!side.customer} and ${m.id} > ${mark})::int` })
      .from(c).leftJoin(m, and(eq(m.orderId, c.orderId), shown)).where(eq(c.orderId, orderId)).groupBy(c.orderId),
    designerOf(orderId),
  ]);
  const messages = n.all === have ? null : (await db.select().from(m).where(and(eq(m.orderId, orderId), shown)).orderBy(desc(m.id)).limit(SHOWN)).reverse().map(x => ({
    id: x.id, mine: side.customer ? x.fromCustomer : !!x.adminId && x.adminId === side.admin.id, fromCustomer: x.fromCustomer,
    from: side.customer ? firstName(x.author) : x.author, text: x.body, at: x.createdAt.toISOString(),
  }));
  return { open: chatOpen(status), designer: designer && firstName(designer.name), count: n.all, messages, unread: n.unread };
}

/** `key` is made by the sender's screen, so a message sent twice (a lost answer, a double tap) is kept once. */
const keep = (orderId: string, key: string, who: { fromCustomer: boolean; adminId: string | null; author: string }, body: string) =>
  getDb().insert(m).values({ orderId, clientKey: key, ...who, body }).onConflictDoNothing();

/* ---------- the customer ---------- */

async function customersOrder(code: string) {
  const mobile = hasDatabase() ? await getCustomerMobile() : null;
  const [order] = mobile ? await getDb().select({ id: o.id, status: o.status, name: o.contactName, started: c.orderId }).from(o)
    .leftJoin(c, eq(c.orderId, o.id)).where(and(hasCode(code), eq(o.mobile, mobile), eq(o.paymentStatus, "paid"))).limit(1) : [];
  return mobile && order ? { ...order, mobile } : null;
}

const Code = z.string().regex(ORDER_CODE);
export const CustomerLook = Look.extend({ code: Code });
export const CustomerSend = z.object({ code: Code, text: z.string().trim().min(1).max(CHAT_MAX), key: z.uuid() });

/** null: signed out, not their order, or not paid. */
export async function customerChat({ code, ...look }: z.infer<typeof CustomerLook>): Promise<ChatView | null> {
  const order = await customersOrder(code);
  if (order && !order.started) return { open: chatOpen(order.status), designer: null, count: 0, messages: [], unread: 0 };
  return order && view(order.id, order.status, { customer: true }, look);
}

export async function customerSays({ code, text, key }: z.infer<typeof CustomerSend>) {
  const order = await customersOrder(code);
  if (!order) throw new ShopError("chatNoAccess", {}, 403);
  if (!chatOpen(order.status)) throw new ShopError("chatClosed", {}, 409);
  await rateLimit(`chat:${order.mobile}`, limit("CHAT_PER_MOBILE"), 600);
  // the first message opens the chat when no designer has yet
  if (!order.started) await getDb().insert(c).values({ orderId: order.id }).onConflictDoNothing();
  await keep(order.id, key, { fromCustomer: true, adminId: null, author: order.name }, text);
  return view(order.id, order.status, { customer: true }, { read: 0, have: 0 });
}

/** For Your orders: which orders have a chat (paid ones only), with whom, and how many messages are new. */
export async function customerChats(orders: { id: string; status: string; paymentStatus: string }[]) {
  const paid = orders.filter(x => x.paymentStatus === "paid");
  if (!paid.length) return new Map<string, { designer: string | null; unread: number }>();
  const a = schema.adminUsers;
  const rows = await getDb().select({
    orderId: c.orderId, designer: a.name,
    unread: sql<number>`(select count(*)::int from order_messages x where x.order_id = ${c.orderId} and not x.from_customer and x.id > ${c.customerRead})`,
  }).from(c).leftJoin(a, eq(a.id, c.designerId)).where(inArray(c.orderId, paid.map(x => x.id)));
  const chats = new Map(rows.map(r => [r.orderId, { designer: r.designer && firstName(r.designer), unread: r.unread }]));
  for (const x of paid) if (!chats.has(x.id) && chatOpen(x.status)) chats.set(x.id, { designer: null, unread: 0 });
  return chats;
}

/* ---------- the team ---------- */

async function teamsOrder(orderId: string, admin: Admin) {
  const id = z.uuid().parse(orderId);
  await mustWorkOn(admin, id);
  const [order] = await getDb().select({ id: o.id, status: o.status, paymentStatus: o.paymentStatus }).from(o).innerJoin(c, eq(c.orderId, o.id)).where(eq(o.id, id)).limit(1);
  if (!order) throw notFound("The chat opens when the customer writes, or when you choose a designer.");
  return order;
}

export async function teamChat(orderId: string, look: unknown, admin: Admin) {
  const order = await teamsOrder(orderId, admin);
  return view(order.id, order.status, { customer: false, admin }, Look.parse(look));
}

export async function teamSays(orderId: string, text: unknown, key: unknown, admin: Admin) {
  const body = Text.parse(text), id = z.uuid().parse(key);
  const order = await teamsOrder(orderId, admin);
  if (!chatOpen(order.status)) throw badRequest("This chat is closed: the order is dispatched or cancelled.");
  if (order.paymentStatus !== "paid") throw badRequest("The customer sees this chat only after the payment is received.");
  await rateLimit(`chat-team:${admin.id}`, 120, 600);
  await keep(order.id, id, { fromCustomer: false, adminId: admin.id, author: admin.name }, body);
  return view(order.id, order.status, { customer: false, admin }, { read: 0, have: 0 });
}

/* ---------- unread for a few minutes: an email ---------- */

/** Claims the chats with an unread message this side was not told about yet, so two servers never send the same email. */
async function claim(toCustomer: boolean) {
  const read = toCustomer ? c.customerRead : c.designerRead, mailed = toCustomer ? c.customerMailed : c.designerMailed;
  const mailedAt = toCustomer ? c.customerMailedAt : c.designerMailedAt;
  const theirs = sql`x.order_id = ${c.orderId} and x.from_customer = ${!toCustomer} and x.id > ${read}`;
  const newest = sql<number>`(select max(x.id) from order_messages x where ${theirs})`;
  return getDb().update(c).set(toCustomer ? { customerMailed: newest, customerMailedAt: new Date() } : { designerMailed: newest, designerMailedAt: new Date() })
    .where(and(
      sql`exists (select 1 from order_messages x where ${theirs} and x.id > ${mailed} and x.created_at < now() - make_interval(mins => ${ALERT_AFTER_MIN}))`,
      sql`(${mailed} <= ${read} or ${mailedAt} is null or ${mailedAt} < now() - interval '1 day')`,
      sql`exists (select 1 from orders where orders.id = ${c.orderId} and orders.status <> 'cancelled')`,
    )).returning({ orderId: c.orderId, read });
}

async function unreadText(orderId: string, fromCustomer: boolean, read: number) {
  const rows = await getDb().select({ body: m.body, author: m.author }).from(m)
    .where(and(eq(m.orderId, orderId), eq(m.fromCustomer, fromCustomer), sql`${m.id} > ${read}`)).orderBy(m.id).limit(20);
  return { text: rows.map(r => r.body).join("\n\n").slice(0, 3000), from: rows.at(-1)?.author ?? "" };
}

/** Run every 5 minutes with the order steps (pipeline.ts). */
export async function sendChatAlerts() {
  for (const { orderId, read } of await claim(true)) {
    const { text, from } = await unreadText(orderId, false, read);
    await mailCustomer("designerMessage", orderId, { message: text, designer: firstName(from) });
  }
  for (const { orderId, read } of await claim(false)) {
    const [{ text, from }, designer, [order]] = await Promise.all([
      unreadText(orderId, true, read), designerOf(orderId), getDb().select({ code: o.code }).from(o).where(eq(o.id, orderId)),
    ]);
    const link = await adminLink(`/admin/artwork/${order.code}`);
    // nobody to answer (the login was removed or switched off): whoever gets the design emails chooses another designer
    await tellTeam("design", {
      subject: `New message from the customer: order ${order.code}`,
      text: [`${from} wrote about order ${order.code}.`, `Message:\n${text.replace(/\n\s*\n/g, "\n")}`, ...(designer?.active ? [] : ["This order has no designer yet, or one who can no longer log in. Answer it yourself, or choose a designer on the order's artwork page."]),
        link ? `Read and answer: ${link}` : "Read and answer it in the admin panel under Artwork."].join("\n\n"),
    }, orderId, designer?.active ? { only: designer.email } : {});
  }
}
