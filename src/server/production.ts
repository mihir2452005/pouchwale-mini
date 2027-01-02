import "server-only";
import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { ADDRESS_CHANGED, DETAILS_CHANGED } from "@/lib/address";
import { chatOpen } from "@/lib/chat";
import { getClosed } from "./order-timer";
import { PRODUCTS, SIZES, dispatchPromise, fmtDate, type FinishId, type SizeId } from "@/lib/catalog";
import { SETUP_KEYS, SHEET_FIELDS, SHEET_KEYS, SHEET_TEXT_MAX, SIZE_KEYS, knownBoxes, sheetValues, type SheetKey, type SheetSetup, type SheetText } from "@/lib/po-sheet";
import {
  DEFAULT_SETUP, LAYER_COUNT, STAGES, STAGE_LABEL, fillLayers, financialYear, layerText, nextStage, orderStatusOf, poNumber,
  type JobStage, type ProductionSetup, type Stage,
} from "@/lib/production";
import { announce, arrived, artworkToAttach, designsOf, hasRoom, jobsBySlot, mb, openArtworkFile, orderFor, PART_BYTES, storePart } from "./artwork";
import { audit } from "./audit";
import { isDesign } from "@/lib/artwork-types";
import type { Admin } from "./auth";
import { getDb, schema } from "./db";
import { AppError, badRequest, log, notFound } from "./errors";
import { ATTACH_MAX_BYTES } from "./integrations";
import { assignItemCodes, codedItems, indiaToday, itemCodesByOrder } from "./item-codes";
import { productionOrderPdf } from "./po-pdf";
import { assignDesigner, designerOf, mustWorkOn } from "./designers";
import { OTHERS_KEPT, Was, keepOthers } from "./merge";
import { ShopError } from "./messages";
import { codeLike } from "./order-code";
import { getPricing } from "./site";
import type { Tx } from "./store";
import { adminLink, tellTeam, wordedMail } from "./team-mail";

/**
 * From artwork to dispatch, variant by variant (production_jobs):
 *  1. the artwork manager sends the customer's files to the designer (sendToDesigner)
 *  2. the designer uploads the version in the company format, which goes to the customer (finishProof)
 *  3. the customer approves it or says what to change (approveProof, askProofChange). Only the customer approves; an
 *     admin can record a yes given by phone when that is switched on in Admin → Production setup
 *  4. the approval gives the variant its DG code and its own production order, emailed to operations
 *  5. Printing, Lamination, Slitting, Pouching and Dispatch each mark it done (finishStage), one after the other
 * The order's own status, which the customer sees, follows from its variants.
 */

type Order = typeof schema.orders.$inferSelect;
type Job = typeof schema.productionJobs.$inferSelect;
const j = schema.productionJobs, o = schema.orders, af = schema.artworkFiles;

/* ---------- Admin → Production setup ---------- */

const SETUP = "production", PO_NUMBERS = "po_numbers";
type PoCounter = { year: string; next: number };

export async function getSetup(db: Pick<Tx, "select"> = getDb()): Promise<ProductionSetup> {
  const [row] = await db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, SETUP)).limit(1);
  const v = (row?.value ?? {}) as Partial<ProductionSetup>;
  // every box is there, empty or not: a form always sends the same ones
  const texts = (keys: SheetKey[], saved: SheetText = {}) => Object.fromEntries(keys.map(k => [k, saved[k] ?? ""])) as SheetText;
  const sheet: SheetSetup = {
    all: texts(SETUP_KEYS, { ...DEFAULT_SETUP.sheet.all, ...v.sheet?.all }),
    size: Object.fromEntries(SIZES.map(s => [s.id, texts(SIZE_KEYS, v.sheet?.size[s.id])])) as SheetSetup["size"],
  };
  const layers = Object.fromEntries(Object.entries(DEFAULT_SETUP.layers).map(([f, std]) => [f, fillLayers(v.layers?.[f as FinishId] ?? std, std)])) as ProductionSetup["layers"];
  return { layers, phoneApproval: v.phoneApproval ?? DEFAULT_SETUP.phoneApproval, sheet };
}
/** What a new PO takes from the setup, for its size. */
const setupFor = (setup: ProductionSetup, size: string): SheetText => ({ ...setup.sheet.all, ...setup.sheet.size[size as SizeId] });

/** The counter, locked until the transaction ends. A new financial year starts again at 1. */
async function lockPoCounter(tx: Tx): Promise<PoCounter> {
  const year = financialYear(new Date());
  await tx.insert(schema.settings).values({ key: PO_NUMBERS, value: { year, next: 1 } }).onConflictDoNothing();
  const [row] = await tx.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, PO_NUMBERS)).for("update");
  const v = row.value as PoCounter;
  return v.year === year ? v : { year, next: 1 };
}

const lastPo = async (db: Pick<Tx, "select">, year: string) =>
  (await db.select({ n: sql<number>`coalesce(max(${j.poSeq}), 0)::int` }).from(j).where(eq(j.poYear, year)))[0].n;

export async function getSetupView() {
  const db = getDb(), year = financialYear(new Date());
  const [setup, [row], last] = await Promise.all([
    getSetup(), db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, PO_NUMBERS)).limit(1), lastPo(db, year),
  ]);
  const saved = row?.value as PoCounter | undefined;
  return { ...setup, year, nextPo: Math.max(saved?.year === year ? saved.next : 1, last + 1), last };
}

const LayerInput = z.object({ material: z.string().trim().max(80), micron: z.number().positive("Microns must be more than 0.").max(2000).nullable() });
const SheetValue = z.string().trim().max(SHEET_TEXT_MAX, `Keep each box under ${SHEET_TEXT_MAX} letters.`);
export const SetupInput = z.object({
  layers: z.object({ matte: z.array(LayerInput).length(LAYER_COUNT), gloss: z.array(LayerInput).length(LAYER_COUNT) }),
  phoneApproval: z.boolean(),
  sheet: z.object({ all: z.record(z.enum(SETUP_KEYS), SheetValue), size: z.record(z.enum(SIZES.map(s => s.id)), z.record(z.enum(SIZE_KEYS), SheetValue)) }),
  nextPo: z.number().int().min(1, "The next PO number must be 1 or higher.").max(9_999_999),
});

/** One PO: its layers, and the boxes typed over by hand. */
export const PoSheetInput = z.object({ layers: SetupInput.shape.layers.shape.matte, typed: z.partialRecord(z.enum(SHEET_KEYS), SheetValue) });

const SETUP_LABEL: Record<string, string> = { matte: "the matte layers", gloss: "the gloss layers", phoneApproval: "the approval by phone", nextPo: "the next PO number" };

/** `was`: the setup the form was opened with, so what a colleague saved since then is kept (see merge.ts). */
export async function saveSetup(typed: z.infer<typeof SetupInput>, was: unknown, admin: Admin): Promise<{ note?: string }> {
  const flat = ({ layers, phoneApproval, sheet, nextPo }: ProductionSetup & { nextPo: number }): Record<string, unknown> => ({
    ...layers, phoneApproval, nextPo, ...Object.fromEntries([["all", sheet.all], ...Object.entries(sheet.size)].flatMap(([part, v]) => Object.entries(v).map(([k, text]) => [`${part}.${k}`, text]))),
  });
  const old = flat(Was.pipe(SetupInput).parse(was));
  return getDb().transaction(async tx => {
    // the lock first: a save that waited here must see what the one before it saved
    const counter = await lockPoCounter(tx), before = await getSetup(tx), last = await lastPo(tx, counter.year);
    const m = keepOthers(flat(typed), old, flat({ ...before, nextPo: Math.max(counter.next, last + 1) }), k => SETUP_LABEL[k] ?? SHEET_FIELDS[k.split(".")[1] as SheetKey].label);
    const part = (name: string, keys: SheetKey[]) => Object.fromEntries(keys.map(k => [k, m.value[`${name}.${k}`]]));
    const { nextPo, ...setup } = SetupInput.parse({
      layers: { matte: m.value.matte, gloss: m.value.gloss }, phoneApproval: m.value.phoneApproval, nextPo: m.value.nextPo,
      sheet: { all: part("all", SETUP_KEYS), size: Object.fromEntries(SIZES.map(s => [s.id, part(s.id, SIZE_KEYS)])) },
    });
    if (nextPo <= last) throw badRequest(`PO ${counter.year}/${last} is already used, so the next one must be ${last + 1} or higher.`);
    const now = new Date();
    await tx.insert(schema.settings).values({ key: SETUP, value: setup, updatedBy: admin.id })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: setup, updatedBy: admin.id, updatedAt: now } });
    await tx.update(schema.settings).set({ value: { year: counter.year, next: nextPo }, updatedBy: admin.id, updatedAt: now }).where(eq(schema.settings.key, PO_NUMBERS));
    await audit(admin, "production.setup", undefined, { ...before, nextPo: counter.next }, { ...setup, nextPo });
    return m.others ? { note: OTHERS_KEPT } : {};
  });
}

/* ---------- helpers ---------- */

/** "variant 2 of 3", or "the artwork" when there is one. */
const which = (order: Pick<Order, "items">, slot: number) => {
  const n = designsOf(order.items).length;
  return n > 1 ? `variant ${slot} of ${n}` : "the artwork";
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The order, locked: every change to its variants goes one after the other. */
async function lockOrder(tx: Tx, id: string): Promise<Order> {
  const [order] = await tx.select().from(o).where(eq(o.id, z.uuid().parse(id))).for("update");
  if (!order) throw notFound("No such order.");
  if (order.status === "cancelled") throw badRequest("This order is cancelled.");
  return order;
}

const addEvent = (tx: Tx, orderId: string, status: Order["status"], note: string, actorId: string | null) =>
  tx.insert(schema.orderEvents).values({ orderId, status, note, actorId });

async function readFile(id: string) {
  const f = await openArtworkFile(id);
  return f && Buffer.from(await new Response(f.stream).arrayBuffer());
}

/* ---------- 1. to the designer ---------- */

/**
 * Sends every variant that isn't with the designer yet to them. `seen` is the newest file the artwork manager looked at,
 * so a file that arrived a moment ago is not sent on unseen. The whole order goes to one designer.
 */
export async function sendToDesigner(orderId: string, input: { note: string; seen: number; designerId: string }, admin: Admin) {
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    // "placed" with a note: a new file was asked for, and the team goes ahead with what was sent after all
    if (order.status !== "artwork_pending" && !(order.status === "placed" && order.artworkFeedback)) throw badRequest("Only artwork waiting to be checked can go to the designer. Reload the page.");
    const files = await tx.select({ slot: af.slot, submission: af.submission }).from(af).where(and(eq(af.orderId, order.id), eq(af.kind, "customer"), eq(af.complete, true)));
    const slots = designsOf(order.items).map(d => d.slot);
    if (slots.some(s => !files.some(f => f.slot === s))) throw badRequest("Not every variant has artwork yet.");
    if (Math.max(0, ...files.map(f => f.submission ?? 0)) !== input.seen) throw badRequest("The customer has just sent a new file. Reload the page and check it first.");
    const jobs = await jobsBySlot(order.id, tx);
    const send = slots.filter(s => !jobs.has(s) || jobs.get(s)!.art === "new_file");
    if (!send.length) throw badRequest("The designer already has every variant. Reload the page.");
    const designer = await assignDesigner(tx, order.id, input.designerId, admin);
    const now = new Date();
    const fresh = { art: "designing" as const, designerNote: input.note, routedAt: now, routedBy: admin.id, customerNote: null, updatedAt: now };
    await tx.insert(j).values(send.map(slot => ({ orderId: order.id, slot, ...fresh }))).onConflictDoUpdate({ target: [j.orderId, j.slot], set: fresh });
    await tx.update(o).set({ status: "artwork_pending", artworkFeedback: null, updatedAt: now }).where(eq(o.id, order.id));
    await addEvent(tx, order.id, "artwork_pending", `Sent to the designer ${designer.name}${send.length < slots.length ? ` (variant ${send.join(", ")})` : ""}${input.note ? `: ${input.note}` : ""}`, admin.id);
    await audit(admin, "artwork.to_designer", order.code, undefined, { variants: send, designer: designer.name, note: input.note });
    return { order, slots: send };
  });
}

/** Gives an order that is already with the designer to another one, who then sees it with its files and its chat. */
export async function changeDesigner(orderId: string, designerId: string, admin: Admin) {
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    if (!chatOpen(order.status)) throw badRequest("This order is already dispatched.");
    if (!(await jobsBySlot(order.id, tx)).size) throw badRequest("Send the artwork to the designer first.");
    const done = await assignDesigner(tx, order.id, designerId, admin);
    if (done.changed) {
      await addEvent(tx, order.id, order.status, `Designer: ${done.name}${done.before ? ` (before: ${done.before})` : ""}`, admin.id);
      await audit(admin, "artwork.designer", order.code, { designer: done.before }, { designer: done.name });
    }
    return { order, ...done };
  });
}

/** Tells a designer an order was given to them after it had already been sent. */
export async function tellNewDesigner(order: Order, link: string | null) {
  const designer = await designerOf(order.id);
  if (!designer) return;
  await tellTeam("design", {
    subject: `Order ${order.code} is now yours`,
    text: [`You are now the designer for order ${order.code} (${order.contactName}).`, "", "The customer’s files, the notes and the chat with the customer are on the order.",
      ...(link ? ["", `Open it: ${link}`] : [])].join("\n"),
  }, order.id, { only: designer.email });
}

/** Emails the designer of the order, and whoever else gets these (Admin → Team emails): new artwork with the customer's files attached, or what the customer wants changed. */
export async function tellDesigner(order: Order, slots: number[], note: string, link: string | null, changes = false) {
  const designs = codedItems(order.items, undefined).filter(d => slots.includes(d.slot));
  await tellTeam("design", async () => {
    // changes are about our own version: the customer's files went out with the first email
    const files = changes ? [] : (await artworkToAttach(order, null, ATTACH_MAX_BYTES).catch(err => {
      log("warn", "artwork could not be read for the designer's email", { order: order.code, err: String(err) });
      return [];
    })).filter(f => slots.includes(f.slot));
    const worded = (attached: boolean) => wordedMail("design", order, link, {
      what: changes ? "Changes asked by the customer" : "New artwork to design", note: note || "None",
      variants: designs.map(d => `- ${d.label}`).join("\n"),
      files: files.length ? files.map(f => `- ${f.name} (${mb(f.size)})${f.unsafe ? ": not attached, the safety check has a warning. View it safely in the admin" : attached && f.content ? "" : ": not attached, download it in the admin"}`).join("\n")
        : changes ? "Same as before, on the order" : "On the order",
    });
    return { mail: { ...(await worded(true)), attachments: files.flatMap(f => (f.content ? [{ filename: f.name, content: f.content }] : [])) }, plain: await worded(false) };
  }, order.id, { also: (await designerOf(order.id))?.email });
}

/**
 * Asks the customer for a new file: they see the note in Your orders and can upload again. `slots`: which variants (all
 * that aren't approved, when left out). Work the designer has done on those stops here.
 */
export async function askNewFile(orderId: string, note: string, slots: number[] | null, admin: Admin) {
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    if (!["placed", "artwork_pending"].includes(order.status)) throw badRequest("This order is past the artwork stage.");
    const jobs = [...(await jobsBySlot(order.id, tx)).values()];
    const back = jobs.filter(x => x.art !== "approved" && (!slots || slots.includes(x.slot)));
    if (jobs.length && !back.length) throw badRequest("Pick a variant that isn’t approved yet.");
    const now = new Date();
    if (back.length) await tx.update(j).set({ art: "new_file", customerNote: null, updatedAt: now }).where(inArray(j.id, back.map(x => x.id)));
    const total = designsOf(order.items).length;
    const text = back.length && back.length < total ? `Variant ${back.map(x => x.slot).sort((a, b) => a - b).join(", ")}: ${note}` : note;
    await tx.update(o).set({ status: "placed", artworkFeedback: text, updatedAt: now }).where(eq(o.id, order.id));
    await addEvent(tx, order.id, "placed", `Asked the customer for new artwork: ${text}`, admin.id);
    await audit(admin, "order.artwork_changes", order.code, { status: order.status }, { status: "placed", feedback: text });
    return { id: order.id, note: text };
  });
}

/* ---------- 2. the designer's version ---------- */

export const PROOF_MAX_MB = 100;
const PREVIEW_MAX = 1_500_000, PAGES_MAX = 6;
export const ProofStart = z.object({
  orderId: z.uuid(), slot: z.number().int().min(1).max(500),
  files: z.array(z.object({ name: z.string().trim().min(1).max(300), size: z.number().int().positive("A file is empty. Choose it again.") })).min(1).max(2, "Choose one file, or a front and a back."),
  previews: z.array(z.number().int().positive().max(PREVIEW_MAX)).min(1, "The file could not be drawn, so the customer couldn’t see it. Save it again as a PDF.").max(PAGES_MAX),
});

function checkDesignable(job: Job | undefined) {
  if (!job) throw badRequest("Send this artwork to the designer first.");
  if (job.art === "new_file") throw badRequest("The customer was asked for a new file. Wait for it, then send it to the designer again.");
  if (job.art === "approved") throw badRequest("The customer has already approved this one, so it can’t be changed.");
}

/** Announces the designer's file and the pictures of its pages the customer will look at. */
export async function startProof(input: z.infer<typeof ProofStart>, admin: Admin) {
  await mustWorkOn(admin, input.orderId);
  const db = getDb();
  const [order] = await db.select({ status: o.status }).from(o).where(eq(o.id, input.orderId)).limit(1);
  if (!order) throw notFound("No such order.");
  if (order.status === "cancelled") throw badRequest("This order is cancelled.");
  checkDesignable((await jobsBySlot(input.orderId)).get(input.slot));
  for (const f of input.files) {
    if (!isDesign(f.name)) throw badRequest(`${f.name} can’t be used. Upload a PDF, or an AI file saved with “Create PDF Compatible File” on.`);
    if (f.size > PROOF_MAX_MB * 1048576) throw badRequest(`${f.name} is larger than ${PROOF_MAX_MB} MB.`);
  }
  const pages = input.previews.map((size, i) => ({ name: `page-${i + 1}.jpg`, size }));
  if (!(await hasRoom([...input.files, ...pages].reduce((n, f) => n + f.size, 0)))) throw new AppError(507, "full", "The database is nearly full, so this file can’t be kept. Tell the superadmin.");
  // a try that stopped halfway makes room for this one
  await db.delete(af).where(and(eq(af.orderId, input.orderId), eq(af.slot, input.slot), inArray(af.kind, ["proof", "preview"]), eq(af.complete, false), isNull(af.submission)));
  const files = await announce(input.orderId, input.slot, "proof", input.files);
  const previews = await announce(input.orderId, input.slot, "preview", pages);
  return { files, previews, partBytes: PART_BYTES };
}

export async function saveProofPart(fileId: string, part: number, data: Buffer, admin: Admin) {
  const [file] = await getDb().select({ orderId: af.orderId }).from(af).where(eq(af.id, fileId)).limit(1);
  if (!file) throw notFound("No such upload.");
  await mustWorkOn(admin, file.orderId);
  return storePart(null, ["proof", "preview"], fileId, part, data);
}

/** The whole version has arrived: it goes to the customer. `ready`: nothing of this order is left with the designer. */
export async function finishProof(orderId: string, fileIds: string[], previewIds: string[], admin: Admin) {
  await mustWorkOn(admin, orderId);
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    const [files, previews] = [await arrived(tx, order.id, "proof", fileIds), await arrived(tx, order.id, "preview", previewIds)];
    const slot = files?.[0]?.slot;
    if (!files || !previews || slot === undefined || [...files, ...previews].some(f => f.slot !== slot)) throw badRequest("The upload did not finish. Try again.");
    const jobs = await jobsBySlot(order.id, tx), job = jobs.get(slot);
    checkDesignable(job);
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${af.submission}), 0)::int` }).from(af).where(eq(af.orderId, order.id));
    const version = last + 1, now = new Date();
    await tx.update(af).set({ complete: true, submission: version }).where(inArray(af.id, [...fileIds, ...previewIds]));
    // the pictures of an older version are only for the customer, who now sees this one
    await tx.delete(af).where(and(eq(af.orderId, order.id), eq(af.slot, slot), eq(af.kind, "preview"), lt(af.submission, version)));
    await tx.update(j).set({ art: "proof", proof: version, proofAt: now, proofBy: admin.id, customerNote: null, updatedAt: now }).where(eq(j.id, job!.id));
    await addEvent(tx, order.id, order.status, `${job!.proof ? "New version of our design" : "Our design"} for ${which(order, slot)} sent to the customer to approve: ${files.map(f => f.name).join(", ")}`, admin.id);
    await audit(admin, "artwork.design_sent", order.code, undefined, { variant: slot, files: files.map(f => f.name) });
    jobs.set(slot, { ...job!, art: "proof" });
    return { id: order.id, ready: ![...jobs.values()].some(x => x.art === "designing" || x.art === "changes") };
  });
}

/* ---------- 3. the customer's answer ---------- */

/** One page of our design as a picture, for the customer who may see this order. */
export async function proofPage(code: string, pass: string | null | undefined, slot: number, page: number) {
  const order = await orderFor(code, pass);
  const job = (await jobsBySlot(order.id)).get(slot);
  if (!job?.proof || !["proof", "approved"].includes(job.art)) throw new ShopError("proofChanged", {}, 409);
  const pages = await getDb().select({ id: af.id }).from(af)
    .where(and(eq(af.orderId, order.id), eq(af.slot, slot), eq(af.kind, "preview"), eq(af.submission, job.proof), eq(af.complete, true))).orderBy(asc(af.createdAt));
  const data = pages[page] && await readFile(pages[page].id);
  if (!data) throw new ShopError("proofFailed", {}, 404);
  return { version: job.proof, image: `data:image/jpeg;base64,${data.toString("base64")}` };
}

/** The variant waiting for an answer, only when it is still the version that was looked at. */
async function waitingProof(tx: Tx, order: Order, slot: number, version: number) {
  const job = (await jobsBySlot(order.id, tx)).get(slot);
  if (!job || job.art !== "proof" || job.proof !== version) return null;
  return job;
}

export async function askProofChange(code: string, pass: string | null | undefined, slot: number, version: number, note: string) {
  const { id } = await orderFor(code, pass);
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, id);
    const job = await waitingProof(tx, order, slot, version);
    if (!job) throw new ShopError("proofChanged", {}, 409);
    await tx.update(j).set({ art: "changes", customerNote: note, updatedAt: new Date() }).where(eq(j.id, job.id));
    await addEvent(tx, order.id, order.status, `The customer asked to change ${which(order, slot)}: ${note}`, null);
    return { order };
  });
}

export async function approveProof(code: string, pass: string | null | undefined, slot: number, version: number) {
  const { id } = await orderFor(code, pass);
  return approve(id, slot, version, null, "");
}

/** A yes given by phone or WhatsApp, written down by an admin. Only when it is switched on. */
export async function recordApproval(orderId: string, slot: number, version: number, how: string, admin: Admin) {
  if (!(await getSetup()).phoneApproval) throw badRequest("Recording an approval is switched off. Only the customer can approve (Admin → Production setup).");
  return approve(orderId, slot, version, admin, how);
}

/** One variant approved: its DG code, its production order, and its place in Printing, all or nothing. */
async function approve(orderId: string, slot: number, version: number, admin: Admin | null, how: string) {
  const rules = await getPricing();
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    const job = await waitingProof(tx, order, slot, version);
    if (!job) throw admin ? badRequest("This design changed. Reload the page.") : new ShopError("proofChanged", {}, 409);
    const now = new Date(), actor = admin?.id ?? null;
    const itemCode = await assignItemCodes(tx, order, slot);
    const counter = await lockPoCounter(tx);
    const poSeq = Math.max(counter.next, (await lastPo(tx, counter.year)) + 1);
    await tx.update(schema.settings).set({ value: { year: counter.year, next: poSeq + 1 }, updatedAt: now }).where(eq(schema.settings.key, PO_NUMBERS));
    const setup = await getSetup(tx), { layers } = setup;
    const design = designsOf(order.items).find(d => d.slot === slot)!;
    await tx.update(j).set({
      art: "approved", approvedAt: now, approvedBy: actor, customerNote: null, poYear: counter.year, poSeq, poDate: indiaToday(),
      layers: design.finish === "gloss" ? layers.gloss : layers.matte, sheet: { setup: setupFor(setup, design.size), typed: {} }, stage: "printing", stageAt: now, updatedAt: now,
    }).where(eq(j.id, job.id));
    const po = `${counter.year}/${poSeq}`;
    await addEvent(tx, order.id, order.status, `${cap(which(order, slot))} approved by the customer${admin ? ` (recorded by the team: ${how})` : ""}. Item code ${itemCode}, PO ${po}`, actor);
    await audit(admin, "artwork.customer_approved", order.code, undefined, { variant: slot, code: itemCode, po, ...(admin && { how }) });

    const jobs = [...(await jobsBySlot(order.id, tx)).values()];
    const status = orderStatusOf(jobs, designsOf(order.items).length);
    const all = status !== "artwork_pending";
    if (all) {
      const { dueAt, guaranteed } = dispatchPromise(order.placedAt, now, rules, await getClosed(tx));
      await tx.update(o).set({ status, artworkFeedback: null, dispatchDueAt: dueAt, dispatchGuaranteed: guaranteed, timerStoppedAt: null, timerPausedDays: 0, dueEdited: false, updatedAt: now }).where(eq(o.id, order.id));
      await addEvent(tx, order.id, "artwork_approved", `Artwork approved. Dispatch by ${fmtDate(dueAt)} (${rules.dispatchDays} working days, ${guaranteed ? "guaranteed" : `not guaranteed: approved more than ${rules.approvalDays} days after the order`}).`, actor);
      // other variants may already be past printing
      if (status !== "artwork_approved") await addEvent(tx, order.id, status, "Other variants are already in production", null);
    }
    return { order, jobId: job.id, all, itemCode, po };
  });
}

/* ---------- 4. the production order ---------- */

export type JobView = Awaited<ReturnType<typeof viewsOf>>[number];

/** All the money went back: nobody works on it any more, and the office cancels it. */
const refundedInFull = (order: Pick<Order, "total" | "refunded">) => order.total > 0 && order.refunded >= order.total;

/** Where the parcel goes and what is written on it so far: Done in Dispatch is refused when it changed after the page was opened. */
const parcelOf = (x: Order) => [x.contactName, x.address, x.city, x.pincode, x.mobile, x.courier ?? "", x.awb ?? ""].join("\n");

/** Jobs with all a screen or the production order PDF shows. No prices; the address and phone number are only shown in Dispatch. */
async function viewsOf(rows: { job: Job; order: Order }[]) {
  if (!rows.length) return [];
  const db = getDb(), ids = [...new Set(rows.map(r => r.order.id))];
  const s = schema.jobSteps, a = schema.adminUsers, e = schema.orderEvents, p = schema.pincodes;
  const [codes, files, steps, moves, states, setup] = await Promise.all([
    itemCodesByOrder(ids),
    db.select({ id: af.id, orderId: af.orderId, slot: af.slot, submission: af.submission, kind: af.kind, name: af.name, mime: af.mime, size: af.size }).from(af)
      .where(and(inArray(af.orderId, ids), inArray(af.kind, ["proof", "preview"]), eq(af.complete, true))).orderBy(asc(af.createdAt)),
    db.select({ jobId: s.jobId, stage: s.stage, undone: s.undone, note: s.note, by: a.name, at: s.createdAt }).from(s).leftJoin(a, eq(a.id, s.actorId))
      .where(inArray(s.jobId, rows.map(r => r.job.id))).orderBy(asc(s.id)),
    // when the delivery address was last changed, by the customer or the team
    db.select({ orderId: e.orderId, at: e.createdAt }).from(e)
      .where(and(inArray(e.orderId, ids), or(sql`starts_with(${e.note}, ${ADDRESS_CHANGED})`, sql`${e.note} ~ ${`^${DETAILS_CHANGED}:.*(address|city|pincode)`}`))).orderBy(asc(e.id)),
    db.select({ pincode: p.pincode, state: p.state }).from(p).where(inArray(p.pincode, [...new Set(rows.map(r => r.order.pincode))])),
    getSetup(),
  ]);
  const movedAt = new Map(moves.map(m => [m.orderId, m.at])), stateOf = new Map(states.map(x => [x.pincode, x.state]));
  return rows.map(({ job, order }) => {
    const d = codedItems(order.items, codes.get(order.id)).find(x => x.slot === job.slot)!;
    const { product, size, finish } = designsOf(order.items).find(x => x.slot === job.slot)!;
    const mine = files.filter(f => f.orderId === order.id && f.slot === job.slot && f.submission === job.proof);
    return {
      id: job.id, slot: job.slot, variants: designsOf(order.items).length, art: job.art, stage: job.stage, stageAt: job.stageAt, approvedAt: job.approvedAt, version: job.proof,
      code: job.approvedAt ? d.code : null, po: poNumber(job), poDate: job.poDate, layers: fillLayers(job.layers ?? [], setup.layers[finish === "gloss" ? "gloss" : "matte"]),
      label: d.label, dims: d.dims, pouches: d.pouches, finish, product, size, sheet: job.sheet,
      order: { id: order.id, code: order.code, placedAt: order.placedAt, name: order.contactName, status: order.status, dueAt: order.dispatchDueAt, timerStopped: !!order.timerStoppedAt, courier: order.courier, awb: order.awb, 
        address: [order.address, `${order.city} ${order.pincode}`, stateOf.get(order.pincode)].filter(Boolean).join(", "), addressChangedAt: movedAt.get(order.id) ?? null, parcel: parcelOf(order), mobile: order.mobile, refunded: refundedInFull(order) },
      files: mine.filter(f => f.kind === "proof").map(f => ({ id: f.id, name: f.name, mime: f.mime, size: f.size })),
      previews: mine.filter(f => f.kind === "preview").map(f => f.id),
      steps: steps.filter(x => x.jobId === job.id),
    };
  });
}

export async function jobView(jobId: string) {
  const rows = await getDb().select({ job: j, order: o }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(eq(j.id, jobId)).limit(1);
  return (await viewsOf(rows))[0] ?? null;
}
export async function jobsOfOrder(orderId: string) {
  const rows = await getDb().select({ job: j, order: o }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(eq(j.orderId, orderId)).orderBy(asc(j.slot));
  return viewsOf(rows);
}

/** The boxes of a PO's PDF as the order and the setup fill them, before anything typed by hand. */
export async function sheetBase(v: JobView): Promise<SheetText> {
  const [rules, designer, setup] = await Promise.all([getPricing(), designerOf(v.order.id), v.sheet?.setup ?? getSetup().then(s => setupFor(s, v.size))]);
  const day = (d: Date | string | null, year: "numeric" | "2-digit" = "2-digit") => (d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year, timeZone: "Asia/Kolkata" }) : "");
  const zipper = PRODUCTS.find(p => p.id === v.product)?.zipper;
  return {
    ...setup,
    dueDate: day(v.order.dueAt, "numeric"), days: String(rules.dispatchDays),
    client: `${v.order.name} + ${v.label}`, salesNo: v.order.code, size: v.dims ? `${SIZES.find(s => s.id === v.size)?.name ?? ""} - ${v.dims}`.replace(/^ - /, "") : "", salesDate: day(v.order.placedAt), artDate: day(v.approvedAt, "numeric"), poDate: day(v.poDate),
    designer: designer?.name ?? "", quantity: v.pouches.toFixed(2), zipper: zipper ? "Yes" : "No",
  };
}

/** The production order PDF of one PO. */
export async function jobBag(v: JobView) {
  const { value } = sheetValues(await sheetBase(v), knownBoxes(v.sheet?.typed), v.layers);
  return productionOrderPdf({ po: v.po ?? "", item: v.code ?? "", printedAt: new Date(), layers: v.layers, value });
}

/** Emails a new production order, with its PDF, to whoever gets the New PO email (Admin → Team emails). */
export async function tellNewPo(jobId: string, link: string | null) {
  const v = await jobView(jobId);
  if (!v?.po) return { ok: false, message: "This variant has no PO yet." };
  const [order] = await getDb().select().from(o).where(eq(o.id, v.order.id)).limit(1);
  return tellTeam("po", async () => {
    const mail = await wordedMail("po", order, link, {
      po: v.po!, codes: v.code ?? "", itemcodes: `${v.code}: ${v.label}`, variant: v.label, dims: v.dims ?? "", pouches: v.pouches.toLocaleString("en-IN"),
      layers: v.layers.map((l, i) => `Layer ${i + 1}: ${layerText(l)}`).join("\n"),
    });
    return { mail: { ...mail, attachments: [{ filename: jobBagName(v), content: await jobBag(v) }] }, plain: mail };
  }, order.id);
}

/** Tells the designer, and whoever else gets the "Artwork to design" emails, that the customer approved a variant. */
export async function tellDesignerApproved(jobId: string) {
  const v = await jobView(jobId);
  if (!v?.po) return;
  const link = await adminLink(`/admin/artwork/${v.order.code}`);
  await tellTeam("design", {
    subject: `Artwork approved: order ${v.order.code}, ${v.code}`,
    text: [`The customer approved your design for order ${v.order.code} (${v.label}).`, "", `Item code: ${v.code}`, `PO: ${v.po}`, "",
      "It is now in Printing. Nothing more to do.", ...(link ? ["", `Open the artwork: ${link}`] : [])].join("\n"),
  }, v.order.id, { also: (await designerOf(v.order.id))?.email });
}
export const jobBagName = (v: Pick<JobView, "po" | "code">) => `PO-${v.po}-${v.code}.pdf`.replace(/[^\w.-]+/g, "-");

/** Saves what was typed on one PO: its layers, and the boxes of its PDF. `was`: what the form was opened with (see merge.ts). */
export async function savePoSheet(jobId: string, input: z.infer<typeof PoSheetInput>, was: unknown, admin: Admin): Promise<{ note?: string }> {
  const flat = ({ layers, typed }: z.infer<typeof PoSheetInput>): Record<string, unknown> => ({ ...typed, layers });
  const old = PoSheetInput.parse(was);
  return getDb().transaction(async tx => {
    const { job, size, finish } = await lockPo(tx, jobId), setupNow = await getSetup(tx);
    // the layers as the form showed them (viewsOf)
    const before = { layers: fillLayers(job.layers ?? [], setupNow.layers[finish === "gloss" ? "gloss" : "matte"]), typed: knownBoxes(job.sheet?.typed) };
    const m = keepOthers(flat(input), flat(old), flat(before), k => (k === "layers" ? "the layers" : SHEET_FIELDS[k as SheetKey].label));
    const { layers, ...rest } = m.value, next = PoSheetInput.parse({ layers, typed: rest });
    // a PO from before the setup had these boxes keeps today's from now on
    const setup = job.sheet?.setup ?? setupFor(setupNow, size);
    await tx.update(j).set({ layers: next.layers, sheet: { setup, typed: next.typed }, updatedAt: new Date() }).where(eq(j.id, job.id));
    await audit(admin, "po.sheet", poNumber(job)!, before, next);
    return m.others ? { note: OTHERS_KEPT } : {};
  });
}

/** Takes the layers and the fixed boxes of one PO again from Production setup. What was typed over by hand stays. */
export async function refreshPoSetup(jobId: string, admin: Admin) {
  return getDb().transaction(async tx => {
    const { job, size, finish } = await lockPo(tx, jobId);
    const setup = await getSetup(tx), layers = finish === "gloss" ? setup.layers.gloss : setup.layers.matte;
    const sheet = { setup: setupFor(setup, size), typed: knownBoxes(job.sheet?.typed) };
    await tx.update(j).set({ layers, sheet, updatedAt: new Date() }).where(eq(j.id, job.id));
    await audit(admin, "po.setup", poNumber(job)!, { layers: job.layers, setup: job.sheet?.setup }, { layers, setup: sheet.setup });
  });
}

async function lockPo(tx: Tx, jobId: string) {
  const [job] = await tx.select().from(j).where(eq(j.id, jobId)).for("update");
  if (!job?.poSeq) throw notFound("No such PO.");
  const [order] = await tx.select({ items: o.items }).from(o).where(eq(o.id, job.orderId)).limit(1);
  return { job, ...designsOf(order.items).find(d => d.slot === job.slot)! };
}

const like = (q: string) => `%${q.replace(/[%_\\]/g, m => "\\" + m)}%`;
const matching = (q?: string) => (q ? or(codeLike(like(q)), ilike(o.contactName, like(q)), sql`(${j.poYear} || '/' || ${j.poSeq}) ilike ${like(q)}`,
  exists(getDb().select({ id: schema.itemCodes.id }).from(schema.itemCodes).where(and(eq(schema.itemCodes.orderId, j.orderId), eq(schema.itemCodes.slot, j.slot), ilike(schema.itemCodes.code, like(q)))))) : undefined);

async function listJobs(where: SQL | undefined, order: SQL[], limit: number, offset: number) {
  const db = getDb();
  const [rows, [{ n }]] = await Promise.all([
    db.select({ job: j, order: o }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(where).orderBy(...order).limit(limit).offset(offset),
    db.select({ n: sql<number>`count(*)::int` }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(where),
  ]);
  return { jobs: await viewsOf(rows), total: n };
}

/** Admin → Production orders, newest first. */
export const listPos = (p: { q?: string; limit: number; offset: number }) =>
  listJobs(and(isNotNull(j.poSeq), matching(p.q)), [desc(j.poYear), desc(j.poSeq)], p.limit, p.offset);

/* ---------- 5. the five stages ---------- */

const atStage = (s: Stage) => and(eq(j.stage, s), ne(o.status, "cancelled"))!;
const pastStage = (s: Stage) => and(inArray(j.stage, [...STAGES.slice(STAGES.indexOf(s) + 1), "done"] as JobStage[]), ne(o.status, "cancelled"))!;

/** What waits at a stage (the nearest dispatch date first), or what has left it (newest first). */
export async function listStage(stage: Stage, p: { tab: "todo" | "done"; q?: string; limit: number; offset: number }) {
  const found = matching(p.q);
  const other = p.tab === "todo" ? pastStage(stage) : atStage(stage);
  const [list, [{ n }]] = await Promise.all([
    listJobs(and(p.tab === "todo" ? atStage(stage) : pastStage(stage), found),
      p.tab === "todo" ? [sql`${o.dispatchDueAt} asc nulls last`, asc(j.approvedAt)] : [desc(j.updatedAt)], p.limit, p.offset),
    getDb().select({ n: sql<number>`count(*)::int` }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(and(other, found)),
  ]);
  return { ...list, counts: p.tab === "todo" ? { todo: list.total, done: n } : { todo: n, done: list.total } };
}

/** Jobs that were waiting at a stage when their order was cancelled in the last 7 days, so the team there stops making them. */
export async function cancelledAtStage(stage: Stage) {
  const e = schema.orderEvents;
  const lately = exists(getDb().select({ id: e.id }).from(e).where(and(eq(e.orderId, o.id), eq(e.status, "cancelled"), sql`${e.createdAt} > now() - interval '7 days'`)));
  return (await listJobs(and(eq(j.stage, stage), eq(o.status, "cancelled"), lately), [desc(o.updatedAt)], 50, 0)).jobs;
}

/** Every job waiting at a stage, the one to dispatch first on top: for the morning emails. */
export async function jobsInFactory() {
  return viewsOf(await getDb().select({ job: j, order: o }).from(j).innerJoin(o, eq(o.id, j.orderId))
    .where(and(inArray(j.stage, [...STAGES]), ne(o.status, "cancelled"))).orderBy(sql`${o.dispatchDueAt} asc nulls last`, asc(j.stageAt)).limit(1000));
}

/** How many jobs wait at each stage, for the side menu. */
export async function stageCounts(): Promise<Partial<Record<Stage, number>>> {
  const rows = await getDb().select({ stage: j.stage, n: sql<number>`count(*)::int` }).from(j).innerJoin(o, eq(o.id, j.orderId))
    .where(and(inArray(j.stage, [...STAGES]), ne(o.status, "cancelled"))).groupBy(j.stage);
  return Object.fromEntries(rows.map(r => [r.stage, r.n]));
}

async function lockJob(tx: Tx, jobId: string) {
  const [at] = await tx.select({ orderId: j.orderId }).from(j).where(eq(j.id, z.uuid().parse(jobId))).limit(1);
  if (!at) throw notFound("No such job.");
  const order = await lockOrder(tx, at.orderId);
  const jobs = [...(await jobsBySlot(order.id, tx)).values()];
  return { order, jobs, job: jobs.find(x => x.id === jobId)! };
}

/** Done at one stage: the job appears at the next one. The answer says which customer update to send, if any. */
export async function finishStage(jobId: string, stage: Stage, v: { note: string; courier?: string; awb?: string; /** the parcel as the page showed it (parcelOf) */ seen?: string }, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, jobs, job } = await lockJob(tx, jobId);
    if (job.stage !== stage) throw badRequest("Someone already moved this job. Reload the page.");
    if (refundedInFull(order)) throw badRequest("This order was refunded in full. Ask the office before you go on: they cancel it.");
    if (stage === "dispatch" && v.seen !== parcelOf(order)) throw badRequest("The delivery address, phone or AWB number of this order changed after you opened this page. Reload the page and check the parcel before you send it.");
    const now = new Date(), to = nextStage(stage), what = cap(which(order, job.slot));
    await tx.update(j).set({ stage: to, stageAt: now, updatedAt: now }).where(eq(j.id, job.id));
    const parcel = stage === "dispatch" ? [v.courier, v.awb].filter(Boolean).join(" ") : "";
    await tx.insert(schema.jobSteps).values({ jobId: job.id, stage, note: [parcel, v.note].filter(Boolean).join(". "), actorId: admin.id });
    const status = orderStatusOf(jobs.map(x => (x.id === job.id ? { ...x, stage: to } : x)), designsOf(order.items).length);
    // variants can leave in several parcels: the order keeps every number
    const others = jobs.some(x => x.id !== job.id && x.stage === "done");
    const add = (had: string | null, now?: string) => (!now ? had : !had || !others ? now : [...new Set([...had.split(", "), ...now.split(", ")])].join(", "));
    const courier = add(order.courier, v.courier), awb = add(order.awb, v.awb);
    // an order still waiting for another variant's approval keeps its status; one moved on by hand is never moved back
    const move = (status === "in_production" && order.status === "artwork_approved") || (status === "dispatched" && order.status !== "dispatched" && order.status !== "delivered");
    await tx.update(o).set({ ...(move && { status }), ...(courier && { courier }), ...(awb && { awb }), updatedAt: now }).where(eq(o.id, order.id));
    await addEvent(tx, order.id, move ? status : order.status, `${what}: ${STAGE_LABEL[stage]} done${v.note ? ` (${v.note})` : ""}${parcel ? `, ${parcel}` : ""}`, admin.id);
    await audit(admin, "production.done", order.code, { stage }, { variant: job.slot, po: poNumber(job), stage: to, note: v.note, courier: v.courier, awb: v.awb });
    return { orderId: order.id, jobId: job.id, event: move ? (status === "dispatched" ? "dispatched" as const : "inProduction" as const) : null, awb, courier, to };
  });
}

/** The courier and AWB number of an order after a parcel of it has left: a missing one, or a correction. `left`: every variant has. */
export async function setAwb(jobId: string, v: { courier: string; awb: string; was: { courier: string; awb: string } }, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, job } = await lockJob(tx, jobId);
    const had = { courier: order.courier ?? "", awb: order.awb ?? "" }, { courier, awb } = v;
    if (job.stage !== "done" || ["delivered", "cancelled"].includes(order.status)) throw badRequest("The AWB number can be changed here once the parcel has left and until the order is delivered. Reload the page.");
    if (had.courier !== v.was.courier || had.awb !== v.was.awb) throw badRequest("Someone else changed the AWB number. Reload the page.");
    if (had.courier === courier && had.awb === awb) throw badRequest("Nothing was changed.");
    await tx.update(o).set({ courier, awb, updatedAt: new Date() }).where(eq(o.id, order.id));
    await addEvent(tx, order.id, order.status, had.awb ? `AWB number corrected: ${courier} ${awb}. Before: ${had.courier} ${had.awb}` : `AWB number added: ${courier} ${awb}`, admin.id);
    await audit(admin, "production.awb", order.code, had, { courier, awb });
    return { orderId: order.id, left: order.status === "dispatched" };
  });
}

/** Takes back a Done pressed by mistake, as long as the next stage hasn't finished and the order hasn't left. */
export async function undoStage(jobId: string, stage: Stage, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, jobs, job } = await lockJob(tx, jobId);
    if (["dispatched", "delivered"].includes(order.status)) throw badRequest("This order is already dispatched and the customer was told, so this can’t be undone.");
    if (job.stage !== nextStage(stage)) throw badRequest("The next stage already finished this job, so it can’t be undone here.");
    const now = new Date();
    await tx.update(j).set({ stage, stageAt: now, updatedAt: now }).where(eq(j.id, job.id));
    // no variant has left any more: the number typed with this Done goes too
    if (stage === "dispatch" && !jobs.some(x => x.id !== job.id && x.stage === "done")) await tx.update(o).set({ courier: null, awb: null, updatedAt: now }).where(eq(o.id, order.id));
    await tx.insert(schema.jobSteps).values({ jobId: job.id, stage, undone: true, actorId: admin.id });
    await addEvent(tx, order.id, order.status, `${cap(which(order, job.slot))}: ${STAGE_LABEL[stage]} is not done after all`, admin.id);
    await audit(admin, "production.undo", order.code, { stage: job.stage }, { variant: job.slot, po: poNumber(job), stage });
  });
}

