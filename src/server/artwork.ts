import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import type { ArtworkKind } from "./db/schema";
import { getCustomerMobile } from "./customer";
import { openToken, signToken } from "./secrets";
import { ShopError } from "./messages";
import { getContent, getPricing } from "./site";
import { variantsOf } from "@/lib/catalog";
import { ARTWORK_HEAD, artworkMime, isArtwork, isJpeg, isPdfInside, maybePdf } from "@/lib/artwork-types";
import { namesFrom } from "@/content/text";
import { log } from "./errors";
import type { ArtStep } from "@/lib/production";
import { givenTo, unreadByDesigner } from "./designers";
import { checkPdf } from "./pdf-check";
import { clientInfo } from "./auth";
import { spendAllowance } from "./rate-limit";
import { codeLike, hasCode } from "./order-code";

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
 *
 * Designs: each order line can be split into several designs (its `variants`), and every design gets its own artwork,
 * sent one design at a time (1 or 2 files each, its "slot"). A design's current files are those of the newest
 * submission for that slot. The order moves to "artwork pending" once every design has files.
 *
 * What happens after that (the designer's version, the customer's approval) is in production.ts. Its files are kept in the
 * same tables under another `kind`, so everything here that is about the customer's own files asks for "customer".
 */

export const PART_BYTES = 4 * 1024 * 1024;
const PASS = "artwork-pass";
const PASS_DAYS = 60;
/** Refuse new files once the database would pass this size (Render's free database holds 1 GB). */
export const DB_CEILING_MB = Number(process.env.ARTWORK_DB_LIMIT_MB) || 950;
/** files per design: one with front and back, or front and back apart */
const MAX_FILES = 2;
/** space one order may use, per design, across every version sent (so one order can't fill the database) */
const ORDER_MB_PER_DESIGN = Number(process.env.ARTWORK_ORDER_MB_PER_DESIGN) || 150;
/** and in all, however many designs it has */
const ORDER_MB_MAX = Number(process.env.ARTWORK_ORDER_MB_MAX) || 600;
/** an unpaid demo order (payments switched off) is for trying the shop, not for storing files */
const DEMO_ORDER_MB = Number(process.env.ARTWORK_DEMO_ORDER_MB) || 25;
/** what one visitor's IP may announce in a day, across every order */
const IP_MB_PER_DAY = Number(process.env.ARTWORK_IP_MB_PER_DAY) || 800;

/** The designs of an order, in order: every line's variants one after the other (slot 1, 2, …). */
export function designsOf(items: Order["items"]) {
  const out: { slot: number; line: number; variant: number; of: number; product: string; finish: string; size: string; qty: number }[] = [];
  items.forEach((it, line) => {
    const of = variantsOf(it);
    for (let v = 1; v <= of; v++) out.push({ slot: out.length + 1, line, variant: v, of, product: it.product, finish: it.finish, size: it.size, qty: it.qty });
  });
  return out.length ? out : [{ slot: 1, line: 0, variant: 1, of: 1, product: "standup", finish: "matte", size: "m", qty: 0 }];
}

type FileRow = { slot: number; submission: number | null };
/** Of a list of complete files, the current ones of each design: the newest submission for that slot. */
export function currentBySlot<T extends FileRow>(files: T[]) {
  const latest = new Map<number, number>();
  for (const f of files) if ((f.submission ?? 0) > (latest.get(f.slot) ?? 0)) latest.set(f.slot, f.submission ?? 0);
  return (slot: number) => files.filter(f => f.slot === slot && (f.submission ?? 0) > 0 && f.submission === latest.get(slot));
}

/** A pass for the browser that placed this order, so it can upload without signing in. */
export const artworkPass = (code: string, mobile: string) => signToken(PASS, { c: code.toUpperCase(), m: mobile }, PASS_DAYS * 86400);

type Order = typeof schema.orders.$inferSelect;

/** The order, if this caller may see its artwork: the upload pass for it, or the signed-in customer's own mobile. */
export async function orderFor(code: string, pass: string | null | undefined): Promise<Order> {
  if (!hasDatabase()) throw new ShopError("artworkNoAccess", {}, 403);
  const o = schema.orders;
  const [order] = await getDb().select().from(o).where(hasCode(code)).limit(1);
  if (!order) throw new ShopError("artworkNoAccess", {}, 403);
  // the pass names the order and the mobile it was placed with: if the team changes the order's mobile, old passes stop
  const p = openToken<{ c: string; m?: string }>(PASS, pass);
  if ((p?.c === order.code || (p && p.c === order.oldCode)) && p.m === order.mobile) return order;
  if ((await getCustomerMobile()) === order.mobile) return order;
  throw new ShopError("artworkNoAccess", {}, 403);
}

/** Paid (or a demo order) and not yet approved, dispatched or cancelled. */
const openForArtwork = (o: Order) => (o.paymentStatus === "paid" || o.paymentStatus === "demo_unpaid") && (o.status === "placed" || o.status === "artwork_pending");

/** The database, or the transaction the caller is in. */
type Reader = Pick<ReturnType<typeof getDb>, "select">;

/** The job of each variant already sent to the designer. */
export async function jobsBySlot(orderId: string, db: Reader = getDb()) {
  const j = schema.productionJobs;
  return new Map((await db.select().from(j).where(eq(j.orderId, orderId))).map(x => [x.slot, x]));
}
/** The customer may (again) send files for this variant: it isn't with the designer, waiting for them, or approved. */
const slotOpen = (job: { art: ArtStep } | undefined) => !job || job.art === "new_file";

async function checkSlot(orderId: string, slot: number, db?: Reader) {
  const job = (await jobsBySlot(orderId, db)).get(slot);
  if (!slotOpen(job)) throw new ShopError(job!.art === "approved" ? "artworkClosed" : "artworkWithDesigner", {}, 409);
}

function checkOpen(o: Order) {
  if (o.status === "cancelled" || !["placed", "artwork_pending"].includes(o.status)) throw new ShopError("artworkClosed", {}, 409);
  if (!openForArtwork(o)) throw new ShopError("artworkNotYet", {}, 409);
}

export type ArtworkFile = { id: string; name: string; size: number; at: string };
export type ArtworkDesign = {
  slot: number;
  /** e.g. "Stand-Up · Medium · Matte · 1,000 pcs", and which of that line's designs this is */
  label: string; variant: number; of: number;
  product: string; finish: string; size: string;
  /** the current files for this design, oldest first; empty until sent */
  files: ArtworkFile[];
  receivedAt: string | null;
  /** upload: files still to come; checking: sent, our team looks at them; designing: our designer makes the print version;
   *  approve: that version waits for the customer; approved: the customer said yes */
  step: "upload" | "checking" | "designing" | "approve" | "approved";
  canUpload: boolean;
  /** the print version to look at (to approve, or as approved): which one (sent back with the answer) and its pages */
  proof: { version: number; pages: number; at: string } | null;
  /** the change the customer asked for, while our designer works on it */
  change: string | null;
};
export type ArtworkState = {
  /** every design of the order, each with its current files */
  designs: ArtworkDesign[];
  /** every design has files */
  complete: boolean;
  /** the current files of every design, oldest first; empty when nothing has been sent */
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
  const f = schema.artworkFiles, e = schema.orderEvents, j = schema.productionJobs;
  const [files, jobs, approvals, content] = await Promise.all([
    db.select({ id: f.id, orderId: f.orderId, submission: f.submission, slot: f.slot, kind: f.kind, name: f.name, size: f.size, at: f.createdAt }).from(f)
      .where(and(inArray(f.orderId, ids), eq(f.complete, true))).orderBy(asc(f.createdAt)),
    db.select({ orderId: j.orderId, slot: j.slot, art: j.art, proof: j.proof, proofAt: j.proofAt, customerNote: j.customerNote }).from(j).where(inArray(j.orderId, ids)),
    db.select({ orderId: e.orderId, at: sql<Date>`min(${e.createdAt})` }).from(e)
      .where(and(inArray(e.orderId, ids), eq(e.status, "artwork_approved"))).groupBy(e.orderId),
    getContent(),
  ]);
  const { describe } = namesFrom(content);
  const toFile = (x: (typeof files)[number]): ArtworkFile => ({ id: x.id, name: x.name, size: x.size, at: x.at.toISOString() });
  for (const o of orders) {
    const of = currentBySlot(files.filter(x => x.orderId === o.id && x.kind === "customer"));
    const designs: ArtworkDesign[] = designsOf(o.items).map(d => {
      const cur = of(d.slot);
      const job = jobs.find(x => x.orderId === o.id && x.slot === d.slot);
      // orders approved the old way have no jobs; after the approval nothing of theirs is open
      const step = job && !slotOpen(job) ? job.art === "approved" ? "approved" as const : job.art === "proof" ? "approve" as const : "designing" as const
        : cur.length ? "checking" as const : "upload" as const;
      const seen = job?.proof && (step === "approve" || step === "approved") ? job : null;
      const pages = seen ? files.filter(x => x.orderId === o.id && x.slot === d.slot && x.kind === "preview" && x.submission === seen.proof).length : 0;
      return {
        step, canUpload: openForArtwork(o) && slotOpen(job),
        proof: seen ? { version: seen.proof!, pages, at: seen.proofAt!.toISOString() } : null, change: job?.art === "changes" ? job.customerNote : null,
        slot: d.slot, label: describe({ ...d, variants: 1 } as never), variant: d.variant, of: d.of,
        product: d.product, finish: d.finish, size: d.size, files: cur.map(toFile), receivedAt: cur.at(-1)?.at.toISOString() ?? null,
      };
    });
    const current = designs.flatMap(d => d.files).sort((a, b) => a.at.localeCompare(b.at));
    const approved = approvals.find(a => a.orderId === o.id)?.at;
    out.set(o.id, {
      designs, complete: designs.every(d => d.files.length > 0),
      files: current,
      receivedAt: current.at(-1)?.at ?? null,
      feedback: o.artworkFeedback,
      approvedAt: approved ? new Date(approved).toISOString() : null,
      canUpload: designs.some(d => d.canUpload),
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
export async function startUpload(code: string, pass: string | null | undefined, files: { name: string; size: number; mime: string }[], slot = 1) {
  const order = await orderFor(code, pass);
  checkOpen(order);
  if (files.length < 1 || files.length > MAX_FILES) throw new ShopError("artworkCount");
  if (!designsOf(order.items).some(d => d.slot === slot)) throw new ShopError("artworkDesign");
  await checkSlot(order.id, slot);
  const { artworkMaxMb } = await getPricing();
  const limit = artworkMaxMb * 1024 * 1024;
  for (const f of files) {
    if (!artworkMime(f.name)) throw new ShopError("artworkType", { name: f.name });
    if (f.size <= 0) throw new ShopError("artworkEmpty", { name: f.name });
    if (f.size > limit) throw new ShopError("artworkTooBig", { name: f.name });
  }
  const db = getDb();
  const af = schema.artworkFiles, mine = eq(af.kind, "customer");
  // pieces of uploads abandoned more than a day ago free their space
  await db.delete(af).where(and(eq(af.complete, false), lt(af.createdAt, sql`now() - interval '1 day'`)));
  // a new try for this design replaces its own unfinished one (a failed send being retried), so that one stops
  // counting against the order's space. Only files never finished: sent versions are never touched.
  await db.delete(af).where(and(eq(af.orderId, order.id), eq(af.slot, slot), mine, eq(af.complete, false), isNull(af.submission)));
  const incoming = files.reduce((a, f) => a + f.size, 0);
  // this order's files so far (sent, or still arriving today), plus these, must fit its share
  const [{ sent }] = await db.select({ sent: sql<string>`coalesce(sum(${af.size}), 0)::bigint` }).from(af)
    .where(and(eq(af.orderId, order.id), mine, or(eq(af.complete, true), sql`${af.createdAt} > now() - interval '1 day'`)));
  const budgetMb = order.paymentStatus === "paid"
    ? Math.min(Math.max(designsOf(order.items).length, 1) * ORDER_MB_PER_DESIGN, ORDER_MB_MAX)
    : DEMO_ORDER_MB;
  const budget = budgetMb * 1024 * 1024;
  if (Number(sent) + incoming > budget) {
    log("warn", "artwork refused: order used its space", { code: order.code, usedMb: Math.round(Number(sent) / 1048576) });
    throw new ShopError("artworkOrderFull", { id: order.code }, 413);
  }
  if (!(await hasRoom(incoming))) throw new ShopError("artworkFull", { id: order.code }, 507);
  // one visitor (IP) can't fill the database by rotating through orders
  const { ip } = await clientInfo();
  await spendAllowance(`artwork-mb:${ip}`, incoming / 1048576, IP_MB_PER_DAY, 86400);
  const rows = await announce(order.id, slot, "customer", files);
  return { files: rows, partBytes: PART_BYTES };
}

/** Whether the database can take this many more bytes. */
export async function hasRoom(incoming: number) {
  // files announced but not fully sent yet will take their space too, so they count already
  const [{ used }] = (await getDb().execute(sql`
    with open_files as (select id, size from artwork_files where not complete and created_at > now() - interval '1 day'),
         got as (select file_id, sum(octet_length(data)) as bytes from artwork_chunks where file_id in (select id from open_files) group by file_id)
    select (pg_database_size(current_database())
      + coalesce((select sum(greatest(o.size - coalesce(g.bytes, 0), 0)) from open_files o left join got g on g.file_id = o.id), 0))::bigint as used`)).rows as { used: string }[];
  if (Number(used) + incoming <= DB_CEILING_MB * 1024 * 1024) return true;
  log("error", "artwork refused: the database is nearly full", { usedMb: Math.round(Number(used) / 1048576), incomingMb: Math.round(incoming / 1048576), ceilingMb: DB_CEILING_MB });
  return false;
}

/** Makes the rows the pieces of these files go to. */
export async function announce(orderId: string, slot: number, kind: ArtworkKind, files: { name: string; size: number }[]) {
  const af = schema.artworkFiles;
  // the files are front first, then back: a millisecond apart so they always list in that order
  const at = Date.now();
  return getDb().insert(af).values(files.map((f, i) => ({
    orderId, slot, kind, createdAt: new Date(at + i), name: f.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "artwork",
    mime: kind === "preview" ? "image/jpeg" : artworkMime(f.name)!, size: f.size, parts: Math.ceil(f.size / PART_BYTES),
  }))).returning({ id: af.id, parts: af.parts });
}

/** Stores one piece of a file that is still being sent. */
export async function savePart(fileId: string, part: number, data: Buffer, code: string, pass: string | null | undefined) {
  const order = await orderFor(code, pass);
  checkOpen(order);
  await storePart(order.id, ["customer"], fileId, part, data);
}

/** The same for any kind of file, once the caller has checked who sends it. */
export async function storePart(orderId: string | null, kinds: ArtworkKind[], fileId: string, part: number, data: Buffer) {
  const db = getDb();
  const af = schema.artworkFiles;
  const [file] = await db.select().from(af).where(and(eq(af.id, fileId), orderId ? eq(af.orderId, orderId) : undefined, inArray(af.kind, kinds), eq(af.complete, false))).limit(1);
  if (!file || part < 0 || part >= file.parts) throw new ShopError("artworkFailed", {}, 404);
  const expected = part === file.parts - 1 ? file.size - part * PART_BYTES : PART_BYTES;
  if (data.length !== expected) throw new ShopError("artworkFailed");
  // the file itself must be what its name says, whatever the browser claimed
  const head = data.subarray(0, ARTWORK_HEAD);
  if (part === 0 && !(file.kind === "customer" ? isArtwork(file.mime, head) : file.kind === "preview" ? isJpeg(head) : isPdfInside(head))) throw new ShopError("artworkType", { name: file.name }, 415);
  // write-once: a piece already stored stays (a retry of the same piece is answered ok). Overwriting it again and
  // again would leave dead copies behind and grow the database without counting against any budget.
  await db.insert(schema.artworkChunks).values({ fileId, part, data })
    .onConflictDoNothing({ target: [schema.artworkChunks.fileId, schema.artworkChunks.part] });
}

/** The files of one kind whose every piece has arrived; null when anything is missing. */
export async function arrived(tx: Reader, orderId: string, kind: ArtworkKind, fileIds: string[]) {
  const af = schema.artworkFiles;
  const files = await tx.select({
    id: af.id, name: af.name, size: af.size, parts: af.parts, slot: af.slot,
    got: sql<number>`(select count(*)::int from artwork_chunks c where c.file_id = ${af.id})`,
    bytes: sql<string>`(select coalesce(sum(octet_length(c.data)), 0)::bigint from artwork_chunks c where c.file_id = ${af.id})`,
  }).from(af).where(and(inArray(af.id, fileIds), eq(af.orderId, orderId), eq(af.kind, kind), eq(af.complete, false), isNull(af.submission)));
  return files.length === fileIds.length && files.every(f => f.got === f.parts && Number(f.bytes) === f.size) ? files : null;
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
    const [now] = await tx.select().from(schema.orders).where(eq(schema.orders.id, order.id)).for("update");
    checkOpen(now);
    const files = await arrived(tx, order.id, "customer", fileIds);
    if (!files) throw new ShopError("artworkFailed");
    const slot = files[0].slot;
    if (files.some(f => f.slot !== slot)) throw new ShopError("artworkFailed");
    await checkSlot(order.id, slot, tx);
    const [{ last, before }] = await tx.select({
      last: sql<number>`coalesce(max(${af.submission}), 0)::int`,
      before: sql<number>`count(*) filter (where ${af.slot} = ${slot} and ${af.complete} and ${af.kind} = 'customer')::int`,
    }).from(af).where(eq(af.orderId, order.id));
    const submission = last + 1;
    await tx.update(af).set({ complete: true, submission }).where(inArray(af.id, fileIds));
    // every design has files now? then the team can check them all
    const designs = designsOf(order.items);
    const sent = await tx.select({ slot: af.slot, at: af.createdAt }).from(af).where(and(eq(af.orderId, order.id), eq(af.kind, "customer"), eq(af.complete, true)));
    // a variant the team asked a new file for counts once a file came in after that
    const jobs = await jobsBySlot(order.id, tx);
    const since = (s: number) => (jobs.get(s)?.art === "new_file" ? jobs.get(s)!.updatedAt : null);
    const got = (s: number) => sent.some(x => x.slot === s && (s === slot || !since(s) || x.at > since(s)!));
    const complete = designs.every(d => got(d.slot));
    const status = complete ? "artwork_pending" : order.status;
    // one design: its new version answers the team's note, so the note goes. Several designs: the note may be about
    // others still to change, and nothing records which, so it stays until the team approves or writes a new one.
    const answered = complete && designs.length === 1;
    await tx.update(schema.orders).set({ status, ...(answered ? { artworkFeedback: null } : {}), updatedAt: new Date() }).where(eq(schema.orders.id, order.id));
    const list = files.map(f => `${f.name} (${mb(f.size)})`).join(", ");
    const which = designs.length > 1 ? ` for variant ${slot} of ${designs.length}` : "";
    const left = designs.length - designs.filter(d => got(d.slot)).length;
    await tx.insert(schema.orderEvents).values({
      orderId: order.id, status,
      note: `${before > 0 ? "New version of the artwork" : "Artwork"}${which} uploaded by the customer: ${list}${complete ? "" : ` (${left} variant${left === 1 ? "" : "s"} still to come)`}`,
    });
    return { submission, files, slot, designs: designs.length, complete, replaced: before > 0 };
  });
  return { order, ...done };
}

export const mb = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/* ---------- for the admin panel ---------- */

/** Every complete file of an order (the customer's, or the designer's versions), newest submission first, each with what the safety check found (null: not checked). */
export async function artworkForAdmin(orderId: string, kind: ArtworkKind = "customer") {
  const af = schema.artworkFiles;
  const files = await getDb().select({ id: af.id, submission: af.submission, slot: af.slot, name: af.name, mime: af.mime, size: af.size, risks: af.risks, createdAt: af.createdAt })
    .from(af).where(and(eq(af.orderId, orderId), eq(af.kind, kind), eq(af.complete, true))).orderBy(desc(af.submission), asc(af.createdAt));
  for (const f of files) if (!f.risks) f.risks = await safetyCheck(f);
  return files;
}

/** The largest PDF the safety check reads: the whole file is held in memory while it is checked. */
const CHECK_MAX_BYTES = 50 * 1024 * 1024;
/** one file at a time, so several big ones can't fill the server's memory together */
let checking: Promise<unknown> = Promise.resolve();

/** Checks a file once and remembers the answer. A CDR (it may hold macros) can't be looked into; pictures from before can't hold scripts. Null when it could not be read now: tried again next time. */
function safetyCheck(f: { id: string; mime: string; size: number }): Promise<string[] | null> {
  const run = checking.then(async () => {
    try {
      const af = schema.artworkFiles;
      // someone else may have checked it while this one waited
      const [now] = await getDb().select({ risks: af.risks }).from(af).where(eq(af.id, f.id)).limit(1);
      if (now?.risks) return now.risks;
      let risks: string[] = [];
      if (!maybePdf(f.mime)) risks = f.mime.startsWith("image/") ? [] : ["format"];
      else {
        if (f.size > CHECK_MAX_BYTES) risks = ["big"];
        else {
          const opened = await openArtworkFile(f.id);
          if (!opened) return null;
          const data = Buffer.from(await new Response(opened.stream).arrayBuffer());
          risks = isPdfInside(data.subarray(0, ARTWORK_HEAD)) ? await checkPdf(data) : ["format"];
        }
      }
      await getDb().update(af).set({ risks }).where(eq(af.id, f.id));
      if (risks.length) log("warn", "artwork: the safety check found something", { file: f.id, risks: risks.join(",") });
      return risks;
    } catch (err) {
      log("error", "artwork: the safety check failed", { file: f.id, err: String(err) });
      return null;
    }
  });
  checking = run;
  return run;
}

/**
 * Artwork files to attach to the team's email, up to `budget` bytes in all: one submission's, or (without one) the current
 * files of every design. A file that doesn't fit is only listed, and never read from the database. Nor is one attached
 * that the safety check stopped at (or could not check): the team sees the warning in Admin first.
 */
export async function artworkToAttach(order: Pick<Order, "id" | "code">, submission: number | null, budget: number) {
  const all = (await artworkForAdmin(order.id)).sort((a, b) => a.slot - b.slot);
  const current = currentBySlot(all);
  const wanted = submission === null ? [...new Set(all.map(f => f.slot))].flatMap(current) : all.filter(f => f.submission === submission);
  const several = new Set(all.map(f => f.slot)).size > 1;
  const files: { name: string; size: number; slot: number; content: Buffer | null; unsafe?: boolean }[] = [];
  let left = budget;
  for (const f of wanted) {
    const unsafe = !f.risks || f.risks.length > 0;
    const fits = !unsafe && f.size <= left;
    const opened = fits ? await openArtworkFile(f.id) : null;
    const content = opened ? Buffer.from(await new Response(opened.stream).arrayBuffer()) : null;
    if (content) left -= content.length;
    // the order (and variant) in front, so files from different orders don't get mixed up in the designer's downloads
    const name = `${order.code}-${several ? `variant-${f.slot}-` : ""}${f.name.replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, "_")}`;
    files.push({ name, size: f.size, slot: f.slot, content, unsafe });
  }
  return files;
}

/** Orders whose artwork is waiting for the team. */
export async function artworkWaitingCount() {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(inTab.check());
  return n;
}

/** This designer's orders with a design to make or a message to read. */
export async function designWaitingCount(designerId: string) {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(and(givenTo(designerId), or(inTab.designer(), sql`${unreadByDesigner} > 0`)));
  return n;
}

/** The designs of an order with the name the team sees, e.g. "Stand-Up · Medium · Matte · 1/2". */
export const designLabels = (items: Order["items"]) => designsOf(items).map(d => ({
  slot: d.slot,
  label: `${items[d.line]?.description.replace(/ · \d+ (designs?|variants?)$/, "") ?? ""}${d.of > 1 ? ` · ${d.variant}/${d.of}` : ""}`,
}));

export const ARTWORK_TABS = ["check", "designer", "customer", "waiting", "approved"] as const;
export type ArtworkTab = (typeof ARTWORK_TABS)[number];
// the few open jobs first and then their orders, so finished orders cost nothing
const artIs = (...steps: ArtStep[]) => sql`orders.id in (select j.order_id from production_jobs j where j.art in (${sql.join(steps.map(s => sql`${s}`), sql`, `)}))`;
/** An order can be under two of these at once: one variant with the designer, another waiting for the customer. */
const inTab: Record<ArtworkTab, () => SQL> = {
  check: () => and(eq(schema.orders.status, "artwork_pending"), sql`(not exists (select 1 from production_jobs j where j.order_id = orders.id) or ${artIs("new_file")})`)!,
  designer: () => and(ne(schema.orders.status, "cancelled"), artIs("designing", "changes"))!,
  customer: () => and(ne(schema.orders.status, "cancelled"), artIs("proof"))!,
  waiting: () => and(eq(schema.orders.status, "placed"), inArray(schema.orders.paymentStatus, ["paid", "demo_unpaid"]))!,
  approved: () => inArray(schema.orders.status, ["artwork_approved", "in_production", "quality_check", "dispatched", "delivered"]),
};

/**
 * Orders by where their artwork is (Admin → Artwork): to send to the designer (longest waiting first), with the designer,
 * waiting for the customer's approval, waiting for the customer's files, and approved. Only what someone checking artwork
 * needs: no prices, payments, phone numbers or addresses. `designerId`: only the orders given to this designer.
 */
export async function listArtworkOrders(p: { tab: ArtworkTab; designerId?: string; q?: string; limit: number; offset: number }) {
  const o = schema.orders;
  const db = getDb();
  const like = p.q ? `%${p.q.replace(/[%_\\]/g, m => "\\" + m)}%` : null;
  const found = and(p.designerId ? givenTo(p.designerId) : undefined, like ? or(codeLike(like), ilike(o.contactName, like)) : undefined);
  const count = async (t: ArtworkTab) => [t, (await db.select({ n: sql<number>`count(*)::int` }).from(o).where(and(inTab[t](), found)))[0].n] as const;
  const [rows, ...counts] = await Promise.all([
    db.select({
      code: o.code, name: o.contactName, items: o.items, status: o.status, feedback: o.artworkFeedback, placedAt: o.placedAt,
      dispatchDueAt: o.dispatchDueAt, sentAt: sql<string | null>`(select max(f.created_at) from artwork_files f where f.order_id = orders.id and f.complete and f.kind = 'customer')`,
      sent: sql<number>`(select count(distinct f.slot)::int from artwork_files f where f.order_id = orders.id and f.complete and f.kind = 'customer')`,
      designer: sql<string | null>`(select d.name from order_chats oc join admin_users d on d.id = oc.designer_id where oc.order_id = orders.id)`, unread: unreadByDesigner,
    }).from(o).where(and(inTab[p.tab](), found)).orderBy(p.tab === "check" || p.tab === "designer" ? asc(o.placedAt) : desc(o.placedAt), desc(o.id)).limit(p.limit).offset(p.offset),
    ...ARTWORK_TABS.map(count),
  ]);
  return { rows, counts: Object.fromEntries(counts) as Record<ArtworkTab, number> };
}

/** Orders with messages from the customer their designer has not read, the longest waiting first. */
export async function unreadChats(designerId?: string) {
  const o = schema.orders;
  return getDb().select({ code: o.code, name: o.contactName, unread: unreadByDesigner }).from(o)
    .where(and(sql`orders.id in (select rc.order_id from order_chats rc join order_messages m on m.order_id = rc.order_id and m.id > rc.designer_read where m.from_customer)`, designerId ? givenTo(designerId) : undefined))
    .orderBy(sql`(select min(m.created_at) from order_messages m join order_chats oc on oc.order_id = m.order_id where m.order_id = orders.id and m.from_customer and m.id > oc.designer_read)`).limit(50);
}

/** One order as the Artwork screen shows it: again without prices, payments, phone or address. */
export async function artworkOrder(code: string) {
  const o = schema.orders;
  const [order] = await getDb().select({
    id: o.id, code: o.code, name: o.contactName, items: o.items, status: o.status, paymentStatus: o.paymentStatus, artworkFeedback: o.artworkFeedback,
    placedAt: o.placedAt, dispatchDueAt: o.dispatchDueAt, dispatchGuaranteed: o.dispatchGuaranteed,
  }).from(o).where(hasCode(code)).limit(1);
  return order ?? null;
}

/** A file and a reader that yields it piece by piece, for the admin's download. */
export async function openArtworkFile(fileId: string) {
  const db = getDb();
  const af = schema.artworkFiles, ac = schema.artworkChunks;
  const [file] = await db.select({ id: af.id, name: af.name, mime: af.mime, size: af.size, parts: af.parts, kind: af.kind, orderId: af.orderId })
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
