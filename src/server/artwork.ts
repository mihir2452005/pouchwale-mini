import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { getCustomerMobile } from "./customer";
import { openToken, signToken } from "./secrets";
import { ShopError } from "./messages";
import { getPricing } from "./site";
import { log } from "./errors";

/**
 * Artwork the customer sends after paying (Your orders, and the thank-you screen right after checkout).
 *
 * Who may upload: the browser that placed the order (it was given a signed upload pass for that order number), or a
 * customer signed in to Your orders with the mobile the order was placed with. Only once the order is paid (or a
 * demo order while payments are switched off), and only until the team approves the artwork.
 *
 * How: the browser announces the files (startUpload), sends each one in pieces of PART_BYTES (savePart, an API
 * route), then closes the submission (finishUpload). Files live in this database, so the size limit set in
 * Admin → Prices & sizes and a ceiling on the database's total size keep it from filling up.
 */

export const PART_BYTES = 4 * 1024 * 1024;
const PASS = "artwork-pass";
const PASS_DAYS = 60;
/** Refuse new files once the database would pass this size (Render's free database holds 1 GB). */
const DB_CEILING_MB = Number(process.env.ARTWORK_DB_LIMIT_MB) || 950;
const MAX_FILES = 2;

/** A pass for the browser that placed this order, so it can upload without signing in. */
export const artworkPass = (code: string) => signToken(PASS, { c: code.toUpperCase() }, PASS_DAYS * 86400);

type Order = typeof schema.orders.$inferSelect;

/** The order, if this caller may see its artwork: the upload pass for it, or the signed-in customer's own mobile. */
async function orderFor(code: string, pass: string | null | undefined): Promise<Order> {
  if (!hasDatabase()) throw new ShopError("artworkNoAccess", {}, 403);
  const o = schema.orders;
  const [order] = await getDb().select().from(o).where(eq(o.code, code.toUpperCase())).limit(1);
  if (!order) throw new ShopError("artworkNoAccess", {}, 403);
  if (openToken<{ c: string }>(PASS, pass)?.c === order.code) return order;
  if ((await getCustomerMobile()) === order.mobile) return order;
  throw new ShopError("artworkNoAccess", {}, 403);
}

/** Paid (or a demo order) and not yet approved, dispatched or cancelled. */
const openForArtwork = (o: Order) => (o.paymentStatus === "paid" || o.paymentStatus === "demo_unpaid") && (o.status === "placed" || o.status === "artwork_pending");

function checkOpen(o: Order) {
  if (o.status === "cancelled" || !["placed", "artwork_pending"].includes(o.status)) throw new ShopError("artworkClosed", {}, 409);
  if (!openForArtwork(o)) throw new ShopError("artworkNotYet", {}, 409);
}

export type ArtworkFile = { id: string; name: string; size: number; at: string };
export type ArtworkState = {
  /** files of the latest submission, oldest first; empty when nothing has been sent */
  files: ArtworkFile[];
  receivedAt: string | null;
  /** what the team asked to change, when they did */
  feedback: string | null;
  approvedAt: string | null;
  /** the customer may send (new) files now */
  canUpload: boolean;
  /** the order is not paid yet, so the box explains that instead */
  waitingForPayment: boolean;
};

/** What the customer sees about their artwork for these orders (by order id). */
export async function artworkStates(orders: Order[]): Promise<Map<string, ArtworkState>> {
  const out = new Map<string, ArtworkState>();
  if (!orders.length) return out;
  const db = getDb();
  const ids = orders.map(o => o.id);
  const f = schema.artworkFiles, e = schema.orderEvents;
  const [files, approvals] = await Promise.all([
    db.select({ id: f.id, orderId: f.orderId, submission: f.submission, name: f.name, size: f.size, at: f.createdAt }).from(f)
      .where(and(inArray(f.orderId, ids), eq(f.complete, true))).orderBy(asc(f.createdAt)),
    db.select({ orderId: e.orderId, at: sql<Date>`min(${e.createdAt})` }).from(e)
      .where(and(inArray(e.orderId, ids), eq(e.status, "artwork_approved"))).groupBy(e.orderId),
  ]);
  for (const o of orders) {
    const mine = files.filter(x => x.orderId === o.id);
    const latest = Math.max(0, ...mine.map(x => x.submission ?? 0));
    const current = mine.filter(x => (x.submission ?? 0) === latest && latest > 0);
    const approved = approvals.find(a => a.orderId === o.id)?.at;
    out.set(o.id, {
      files: current.map(x => ({ id: x.id, name: x.name, size: x.size, at: x.at.toISOString() })),
      receivedAt: current.at(-1)?.at.toISOString() ?? null,
      feedback: o.artworkFeedback,
      approvedAt: approved ? new Date(approved).toISOString() : null,
      canUpload: openForArtwork(o),
      waitingForPayment: o.status === "placed" && !openForArtwork(o),
    });
  }
  return out;
}

/** The artwork box for one order, for the browser that placed it or its signed-in customer. */
export async function artworkStateFor(code: string, pass: string | null | undefined) {
  const order = await orderFor(code, pass);
  return (await artworkStates([order])).get(order.id)!;
}

/** Announces the files about to be sent; returns where each one goes. */
export async function startUpload(code: string, pass: string | null | undefined, files: { name: string; size: number; mime: string }[]) {
  const order = await orderFor(code, pass);
  checkOpen(order);
  if (files.length < 1 || files.length > MAX_FILES) throw new ShopError("artworkCount");
  const { artworkMaxMb } = await getPricing();
  const limit = artworkMaxMb * 1024 * 1024;
  for (const f of files) {
    if (f.size <= 0) throw new ShopError("artworkEmpty", { name: f.name });
    if (f.size > limit) throw new ShopError("artworkTooBig", { name: f.name });
  }
  const db = getDb();
  const af = schema.artworkFiles;
  // pieces of uploads abandoned more than a day ago free their space
  await db.delete(af).where(and(eq(af.complete, false), lt(af.createdAt, sql`now() - interval '1 day'`)));
  const incoming = files.reduce((a, f) => a + f.size, 0);
  const [{ used }] = (await db.execute(sql`select pg_database_size(current_database())::bigint as used`)).rows as { used: string }[];
  if (Number(used) + incoming > DB_CEILING_MB * 1024 * 1024) {
    log("error", "artwork refused: the database is nearly full", { usedMb: Math.round(Number(used) / 1048576), incomingMb: Math.round(incoming / 1048576), ceilingMb: DB_CEILING_MB });
    throw new ShopError("artworkFull", { id: order.code }, 507);
  }
  const rows = await db.insert(af).values(files.map(f => ({
    orderId: order.id, name: f.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "artwork",
    mime: (f.mime || "application/octet-stream").slice(0, 120), size: f.size, parts: Math.ceil(f.size / PART_BYTES),
  }))).returning({ id: af.id, parts: af.parts });
  return { files: rows, partBytes: PART_BYTES };
}

/** Stores one piece of a file that is still being sent. */
export async function savePart(fileId: string, part: number, data: Buffer, code: string, pass: string | null | undefined) {
  const order = await orderFor(code, pass);
  checkOpen(order);
  const db = getDb();
  const af = schema.artworkFiles;
  const [file] = await db.select().from(af).where(and(eq(af.id, fileId), eq(af.orderId, order.id), eq(af.complete, false))).limit(1);
  if (!file || part < 0 || part >= file.parts) throw new ShopError("artworkFailed", {}, 404);
  const expected = part === file.parts - 1 ? file.size - part * PART_BYTES : PART_BYTES;
  if (data.length !== expected) throw new ShopError("artworkFailed");
  await db.insert(schema.artworkChunks).values({ fileId, part, data })
    .onConflictDoUpdate({ target: [schema.artworkChunks.fileId, schema.artworkChunks.part], set: { data } });
}

/** Closes a submission once every piece of every file has arrived; the order moves to "artwork pending". */
export async function finishUpload(code: string, pass: string | null | undefined, fileIds: string[]) {
  const order = await orderFor(code, pass);
  checkOpen(order);
  if (fileIds.length < 1 || fileIds.length > MAX_FILES) throw new ShopError("artworkCount");
  const db = getDb();
  const af = schema.artworkFiles;
  const done = await db.transaction(async tx => {
    // one submission at a time per order
    await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, order.id)).for("update");
    const files = await tx.select({
      id: af.id, name: af.name, size: af.size, parts: af.parts,
      got: sql<number>`(select count(*)::int from artwork_chunks c where c.file_id = ${af.id})`,
      bytes: sql<string>`(select coalesce(sum(octet_length(c.data)), 0)::bigint from artwork_chunks c where c.file_id = ${af.id})`,
    }).from(af).where(and(inArray(af.id, fileIds), eq(af.orderId, order.id), eq(af.complete, false), isNull(af.submission)));
    if (files.length !== fileIds.length || files.some(f => f.got !== f.parts || Number(f.bytes) !== f.size)) throw new ShopError("artworkFailed");
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${af.submission}), 0)::int` }).from(af).where(eq(af.orderId, order.id));
    const submission = last + 1;
    await tx.update(af).set({ complete: true, submission }).where(inArray(af.id, fileIds));
    await tx.update(schema.orders).set({ status: "artwork_pending", artworkFeedback: null, updatedAt: new Date() }).where(eq(schema.orders.id, order.id));
    const list = files.map(f => `${f.name} (${mb(f.size)})`).join(", ");
    await tx.insert(schema.orderEvents).values({
      orderId: order.id, status: "artwork_pending",
      note: `${submission > 1 ? `New artwork (version ${submission})` : "Artwork"} uploaded by the customer: ${list}`,
    });
    return { submission, files };
  });
  return { order, ...done };
}

export const mb = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/* ---------- for the admin panel ---------- */

/** Every complete file of an order, newest submission first. */
export async function artworkForAdmin(orderId: string) {
  const af = schema.artworkFiles;
  return getDb().select({ id: af.id, submission: af.submission, name: af.name, mime: af.mime, size: af.size, createdAt: af.createdAt })
    .from(af).where(and(eq(af.orderId, orderId), eq(af.complete, true))).orderBy(desc(af.submission), asc(af.createdAt));
}

/** Orders whose artwork is waiting for the team. */
export async function artworkWaitingCount() {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(eq(schema.orders.status, "artwork_pending"));
  return n;
}

/** A file and a reader that yields it piece by piece, for the admin's download. */
export async function openArtworkFile(fileId: string) {
  const db = getDb();
  const af = schema.artworkFiles, ac = schema.artworkChunks;
  const [file] = await db.select({ id: af.id, name: af.name, mime: af.mime, size: af.size, parts: af.parts, orderId: af.orderId })
    .from(af).where(and(eq(af.id, fileId), eq(af.complete, true))).limit(1);
  if (!file) return null;
  let part = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (part >= file.parts) return controller.close();
      const [row] = await db.select({ data: ac.data }).from(ac).where(and(eq(ac.fileId, file.id), eq(ac.part, part))).limit(1);
      part++;
      if (!row) return controller.error(new Error("artwork piece missing"));
      controller.enqueue(new Uint8Array(row.data));
    },
  });
  return { file, stream };
}
