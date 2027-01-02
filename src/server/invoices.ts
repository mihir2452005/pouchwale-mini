import "server-only";
import { and, asc, desc, eq, exists, gte, ilike, inArray, isNull, lt, ne, not, notExists, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { linePieces } from "@/lib/catalog";
import { isValidGstin } from "@/lib/gstin";
import {
  DEFAULT_INVOICE_SETUP, computeInvoice, creditLines, draftProblems, eInvoiceBody, eInvoiceProblems, fitsFormat, formatProblem, isHsn, leftOf, needsIrn, numberFrom, rateOf, rupees, setupMissing, stateCodeOf, withoutGst,
  type CreditInput, type FinalInvoice, type InvoiceDraft, type InvoiceKind, type InvoiceLine, type InvoiceSetup, type Totals,
} from "@/lib/invoice";
import { financialYear } from "@/lib/production";
import { designsOf } from "./artwork";
import { audit } from "./audit";
import type { Admin } from "./auth";
import { sha256 } from "./crypto";
import { mailInvoice } from "./customer-mail";
import { getDb, schema } from "./db";
import { readEInvoice } from "./e-invoice";
import { AppError, badRequest, log, notFound } from "./errors";
import { NoAnswer, getPortal, lookupBusiness, noAnswerAs, openPortal, portalOn, register, type Portal } from "./gst-portal";
import { invoicePdf, type Copy } from "./invoice-pdf";
import { codedItems, itemCodesByOrder } from "./item-codes";
import { OTHERS_KEPT, mergeForm } from "./merge";
import { codeLike } from "./order-code";
import { findPincode } from "./pincodes";
import { getContent } from "./site";
import type { Tx } from "./store";
import { adminLink, tellTeam } from "./team-mail";
import { stageTeam } from "./team-people";

/**
 * GST invoices (Admin → Invoices):
 *  1. when every variant of an order is done in Pouching, a draft is made from the order and the accountant is emailed
 *     (draftWhenReady). Orders from before the production stages get theirs by hand (makeDraft)
 *  2. the accountant corrects it (saveDraft), sends it back to the team with a note (sendBack), or approves it
 *  3. approving gives it the next number of the financial year and freezes it; the customer gets it by email and in Your orders.
 *     For a customer with a GSTIN it is registered with the government first (registerNow, when that is set up); without
 *     the connection it waits until the accountant has added the government's e-invoice number (saveIrn)
 *  4. after that only a credit note corrects it (makeCredit)
 * A customer with a GSTIN, while the connection to the government is off: the accountant makes the invoice in the
 * company's own accounts and uploads its PDF instead of approving (approveOwn). Its credit notes are uploaded too.
 */

type Order = typeof schema.orders.$inferSelect;
type Row = typeof schema.invoices.$inferSelect;
type Db = Pick<Tx, "select">;
const v = schema.invoices, o = schema.orders, r = schema.paymentRequests, j = schema.productionJobs;

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const EVENT = { invoice: "invoice", credit_note: "creditNote" } as const;

/* ---------- Admin → Invoice setup ---------- */

const SETUP = "invoice", NUMBERS = "invoice_numbers";
type Counters = Partial<Record<InvoiceKind, { fy: string; next: number }>>;

export async function getInvoiceSetup(db: Db = getDb()): Promise<InvoiceSetup> {
  const [row] = await db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, SETUP)).limit(1);
  return { ...DEFAULT_INVOICE_SETUP, ...(row?.value as Partial<InvoiceSetup> | undefined) };
}

const lastSeq = async (db: Db, kind: InvoiceKind, fy: string) =>
  (await db.select({ n: sql<number>`coalesce(max(${v.seq}), 0)::int` }).from(v).where(and(eq(v.kind, kind), eq(v.fy, fy))))[0].n;

/** The counters, locked until the transaction ends, so two approvals can never take the same number or leave a gap. */
async function lockNumbers(tx: Tx, fy: string) {
  await tx.insert(schema.settings).values({ key: NUMBERS, value: {} }).onConflictDoNothing();
  const [row] = await tx.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, NUMBERS)).for("update");
  const saved = row.value as Counters;
  const next = async (kind: InvoiceKind) => Math.max(saved[kind]?.fy === fy ? saved[kind].next : 1, (await lastSeq(tx, kind, fy)) + 1);
  return { invoice: await next("invoice"), credit_note: await next("credit_note") };
}
const saveNumbers = (tx: Tx, fy: string, n: Record<InvoiceKind, number>, adminId: string) =>
  tx.update(schema.settings).set({ value: { invoice: { fy, next: n.invoice }, credit_note: { fy, next: n.credit_note } } satisfies Counters, updatedBy: adminId, updatedAt: new Date() }).where(eq(schema.settings.key, NUMBERS));

/** The name and address of the website are filled in to start with; nothing counts until it is saved. */
const filledIn = (setup: InvoiceSetup, { brand }: Awaited<ReturnType<typeof getContent>>) => ({ ...setup, name: setup.name || brand.legal, address: setup.address || brand.address });

export async function getInvoiceSetupView() {
  const db = getDb(), fy = financialYear(new Date());
  const [setup, [row], lastInvoice, lastCredit, content] = await Promise.all([
    getInvoiceSetup(), db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, NUMBERS)).limit(1), lastSeq(db, "invoice", fy), lastSeq(db, "credit_note", fy), getContent(),
  ]);
  const saved = (row?.value ?? {}) as Counters;
  const next = (kind: InvoiceKind, last: number) => Math.max(saved[kind]?.fy === fy ? saved[kind].next : 1, last + 1);
  return {
    setup: filledIn(setup, content),
    missing: setupMissing(setup), fy, lastInvoice, lastCredit, nextInvoice: next("invoice", lastInvoice), nextCredit: next("credit_note", lastCredit),
  };
}

const text = (max: number) => z.string().trim().max(max);
const Gstin = text(20).toUpperCase();
const seqInput = z.number({ error: "Enter the next number." }).int().min(1, "The next number must be 1 or higher.").max(9_999_999);
export const InvoiceSetupInput = z.object({
  name: text(160), address: text(600), extra: text(400), bank: text(600), terms: text(1500), signatory: text(80),
  gstin: Gstin.refine(s => !s || isValidGstin(s), "The company GSTIN is not valid. Check each character."),
  hsn: text(8).refine(s => !s || isHsn(s), "The HSN code has 6 or 8 digits."),
  shippingHsn: text(8).refine(s => !s || isHsn(s), "The shipping code has 6 or 8 digits."),
  unit: text(10).toUpperCase().refine(Boolean, "Enter the unit, for example PCS."),
  city: text(50), pincode: text(6).refine(s => !s || /^[1-9]\d{5}$/.test(s), "The company pincode has 6 digits."),
  shippingTaxed: z.boolean(), invoiceFormat: text(30), creditFormat: text(30), nextInvoice: seqInput, nextCredit: seqInput,
});

const SETUP_LABEL: Record<string, string> = {
  name: "the company name", address: "the address", city: "the city", pincode: "the pincode", gstin: "the GSTIN", extra: "the lines under the address", signatory: "the text under the signature",
  hsn: "the HSN code", shippingHsn: "the shipping code", unit: "the unit", shippingTaxed: "the GST in the shipping price", bank: "the bank details", terms: "the terms",
  invoiceFormat: "the invoice format", creditFormat: "the credit note format", nextInvoice: "the next invoice number", nextCredit: "the next credit note number",
};

/** `was`: what the form showed when it was opened. A field someone else saved meanwhile is kept. */
export async function saveInvoiceSetup(typed: z.infer<typeof InvoiceSetupInput>, was: unknown, admin: Admin): Promise<{ note?: string }> {
  const fy = financialYear(new Date()), content = await getContent();
  return getDb().transaction(async tx => {
    // the lock first: a save that waited here must see what the one before it saved
    const next = await lockNumbers(tx, fy), before = await getInvoiceSetup(tx);
    const m = mergeForm(typed, was, { ...filledIn(before, content), nextInvoice: next.invoice, nextCredit: next.credit_note }, k => SETUP_LABEL[k] ?? k);
    const { nextInvoice, nextCredit, ...setup } = m.value;
    for (const f of [setup.invoiceFormat, setup.creditFormat]) { const problem = formatProblem(f); if (problem) throw badRequest(problem); }
    if (setup.invoiceFormat === setup.creditFormat) throw badRequest("Invoices and credit notes need different number formats.");
    const uploaded = await tx.select({ number: v.number }).from(v).where(eq(v.own, true));
    const clash = uploaded.find(x => [setup.invoiceFormat, setup.creditFormat].some(f => fitsFormat(x.number!, f)));
    if (clash) throw badRequest(`${clash.number} was uploaded from your own accounts and looks the same as these numbers. Give the website’s numbers a letter of their own, for example INV/{fy}/W{number}.`);
    const [lastInvoice, lastCredit] = [await lastSeq(tx, "invoice", fy), await lastSeq(tx, "credit_note", fy)];
    if (nextInvoice <= lastInvoice) throw badRequest(`Invoice ${lastInvoice} of ${fy} is already used, so the next one must be ${lastInvoice + 1} or higher.`);
    if (nextCredit <= lastCredit) throw badRequest(`Credit note ${lastCredit} of ${fy} is already used, so the next one must be ${lastCredit + 1} or higher.`);
    await tx.insert(schema.settings).values({ key: SETUP, value: setup, updatedBy: admin.id })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: setup, updatedBy: admin.id, updatedAt: new Date() } });
    await saveNumbers(tx, fy, { invoice: nextInvoice, credit_note: nextCredit }, admin.id);
    // drafts made before the codes were known, or with one that is too short, get them now
    const waiting = await tx.select({ id: v.id, draft: v.draft, version: v.version }).from(v).where(ne(v.status, "approved")).for("update");
    for (const { id, draft, version } of waiting) {
      if (!draft?.lines.some(l => !isHsn(l.hsn))) continue;
      const lines = draft.lines.map(l => ({ ...l, hsn: isHsn(l.hsn) ? l.hsn : (l.kind === "shipping" && setup.shippingHsn) || setup.hsn }));
      await tx.update(v).set({ draft: { ...draft, lines }, version: version + 1 }).where(eq(v.id, id));
    }
    await audit(admin, "invoice.setup", undefined, { ...before, nextInvoice: next.invoice, nextCredit: next.credit_note }, { ...setup, nextInvoice, nextCredit });
    return m.others ? { note: OTHERS_KEPT } : {};
  });
}

/* ---------- the draft, made from the order ---------- */

type Extra = Pick<typeof r.$inferSelect, "code" | "amount" | "reason" | "extraPieces">;
const paidExtras = (db: Db, orderId: string): Promise<Extra[]> =>
  db.select({ code: r.code, amount: r.amount, reason: r.reason, extraPieces: r.extraPieces }).from(r).where(and(eq(r.orderId, orderId), eq(r.status, "paid"), eq(r.forOrder, false))).orderBy(asc(r.createdAt));

/** What the customer owes for the order as it stands: the order, and the extra payments that came in. */
const chargedFor = (order: Order, extras: Extra[]) => order.total + extras.reduce((n, e) => n + e.amount, 0);
const receivedFor = (order: Order, extras: Extra[]) => (order.paymentStatus === "paid" ? order.total : 0) + extras.reduce((n, e) => n + e.amount, 0);

/** Changes when anything on the order that is printed on the invoice changes. */
const sourceOf = (order: Order, extras: Extra[]) => sha256(JSON.stringify([
  order.contactName, order.gstin, order.address, order.city, order.pincode, order.shipping, order.total,
  order.items.map(i => [i.description, i.qty, i.variants ?? 1, i.subtotal, i.gst]), extras,
]));

async function draftOf(order: Order, extras: Extra[], setup: InvoiceSetup): Promise<InvoiceDraft> {
  const [pin, codes] = await Promise.all([findPincode(order.pincode), itemCodesByOrder([order.id])]);
  const state = stateCodeOf(pin?.state ?? "");
  const gstin = order.gstin?.trim().toUpperCase() ?? "";
  const coded = codedItems(order.items, codes.get(order.id));
  const place = { name: order.contactName, address: order.address, city: order.city, pincode: order.pincode, state };
  const lines: InvoiceLine[] = order.items.map((it, i) => {
    const mine = coded.filter(d => d.line === i && d.code).map(d => d.code);
    // the quantity has its own column, so it is left out of the description
    const what = it.description.split(" · ").filter(p => !/\bpouch(es)?\b/i.test(p) || !/\d/.test(p)).join(" · ");
    const size = it.dims ? `H ${it.dims.h} × W ${it.dims.w} mm, gusset ${it.dims.g} mm` : "";
    const qty = linePieces(it);
    return { kind: "pouch", description: [what, size, mine.join(", ")].filter(Boolean).join("\n"), hsn: setup.hsn, unit: setup.unit, rate: rateOf(it.subtotal, it.gst), qty, baseQty: qty, amount: it.subtotal };
  });
  const rate = lines[0]?.rate ?? 0;
  for (const e of extras) {
    const qty = e.extraPieces || 1;
    lines.push({ kind: "extra", description: `${e.reason} (${e.code})`, hsn: setup.hsn, unit: e.extraPieces ? setup.unit : "NOS", rate, qty, baseQty: qty, amount: withoutGst(e.amount, rate) });
  }
  if (order.shipping > 0) {
    const taxed = setup.shippingTaxed ? rate : 0;
    lines.push({ kind: "shipping", description: "Shipping", hsn: setup.shippingHsn || setup.hsn, unit: "NOS", rate: taxed, qty: 1, baseQty: 1, amount: withoutGst(order.shipping, taxed) });
  }
  // the state of a business is in its GSTIN; the goods go to the delivery address, which decides the place of supply
  return { buyer: { ...place, state: isValidGstin(gstin) ? gstin.slice(0, 2) : state, gstin }, ship: place, placeOfSupply: state, lines };
}

/** The amounts shown in lists while it is a draft. Without the company GSTIN the split isn't known yet: counted as in-state. */
const figures = (d: InvoiceDraft, setup: InvoiceSetup, charged: number) => {
  const { totals: t } = computeInvoice(d, setup.gstin.slice(0, 2) || d.placeOfSupply, charged);
  return { taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total };
};

async function lockOrder(tx: Tx, id: string) {
  const [order] = await tx.select().from(o).where(eq(o.id, z.uuid().parse(id))).for("update");
  if (!order) throw notFound("No such order.");
  return order;
}
const addEvent = (tx: Tx, order: Order, note: string, actorId: string | null) => tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note, actorId });

/** Makes the draft of an order. Null: it already has an invoice (`auto`: or ever had one). */
async function newDraft(orderId: string, admin: Admin | null, auto: boolean) {
  return getDb().transaction(async tx => {
    const order = await lockOrder(tx, orderId);
    if (order.status === "cancelled") { if (auto) return null; throw badRequest("This order is cancelled."); }
    if (!["paid", "demo_unpaid"].includes(order.paymentStatus)) { if (auto) return null; throw badRequest("This order is not paid yet."); }
    const had = await tx.select({ closed: v.closed }).from(v).where(and(eq(v.orderId, order.id), eq(v.kind, "invoice")));
    if (had.some(x => !x.closed) || (auto && had.length)) return null;
    const [extras, setup] = [await paidExtras(tx, order.id), await getInvoiceSetup(tx)];
    const draft = await draftOf(order, extras, setup);
    const [row] = await tx.insert(v).values({ orderId: order.id, draft, source: sourceOf(order, extras), ...figures(draft, setup, chargedFor(order, extras)) }).returning({ id: v.id });
    await addEvent(tx, order, "Draft invoice made, waiting for the accountant", admin?.id ?? null);
    if (admin) await audit(admin, "invoice.draft", order.code);
    return row.id;
  });
}

/** Every variant is done in Pouching: the draft is made and the accountant told. Never throws: production goes on without it. */
export async function draftWhenReady(orderId: string) {
  try {
    const db = getDb();
    const [[order], jobs] = await Promise.all([db.select().from(o).where(eq(o.id, orderId)).limit(1), db.select({ stage: j.stage }).from(j).where(eq(j.orderId, orderId))]);
    if (!order || jobs.length < designsOf(order.items).length || !jobs.every(x => x.stage === "dispatch" || x.stage === "done")) return;
    const id = await newDraft(orderId, null, true);
    if (id) await tellAccountant(id);
  } catch (err) {
    log("error", "draft invoice not made", { orderId, err: err instanceof Error ? err.stack : String(err) });
  }
}

export async function makeDraft(orderId: string, admin: Admin) {
  const id = await newDraft(orderId, admin, false);
  if (!id) throw badRequest("This order already has an invoice. Reload the page.");
  return id;
}

/* ---------- emails to the team ---------- */

const openIt = (link: string | null) => (link ? `Open it: ${link}` : "Open it in the admin panel under Invoices.");

/** A draft is waiting: to the people ticked for Invoices in Admin → Team emails. */
export async function tellAccountant(id: string, again = false) {
  const x = await invoiceView(id);
  if (!x || x.row.status !== "draft") return;
  const link = await adminLink(`/admin/invoices/${id}`);
  const missing = [...x.missing.map(m => `Fill in the ${m} in Invoice setup.`), ...x.problems];
  await tellTeam("invoices", {
    subject: `Invoice to ${x.own ? "make and upload" : "approve"}: order ${x.order.code}, ${rupees(x.row.total)}`,
    text: [
      again ? `Order ${x.order.code} is corrected, and its invoice waits for you again.` : `The pouches of order ${x.order.code} are made. ${x.own ? "The customer has a GSTIN: make the GST invoice in your accounts, then upload its PDF." : "The draft invoice waits for your approval."}`, "",
      `Customer: ${x.draft!.buyer.name}`, `GSTIN: ${x.draft!.buyer.gstin || "none"}`, `Total with GST: ${rupees(x.row.total)}`, `Received: ${rupees(x.received)}`,
      ...(missing.length ? ["", `Before you can ${x.own ? "upload" : "approve"} it:`, ...missing.map(m => `- ${m}`)] : []),
      "", `It goes to the customer only after you ${x.own ? "upload" : "approve"} it.`, openIt(link),
    ].join("\n"),
  }, x.order.id);
}

/** The accountant sent it back: to the people who get the new orders. */
export async function tellSentBack(id: string, by: string) {
  const x = await invoiceView(id);
  if (!x || x.row.status !== "sent_back") return;
  const link = await adminLink(`/admin/orders/${x.order.code}`);
  await tellTeam("orders", {
    subject: `Invoice sent back: order ${x.order.code}, ${x.order.contactName}`,
    text: [`${by} sent back the invoice of order ${x.order.code}.`, "", `What to correct: ${x.row.backNote}`, "", "Correct the order, then press “Send to the accountant again” on it.", link ? `Open the order: ${link}` : "Open it in the admin panel under Orders."].join("\n"),
  }, x.order.id);
}

/** Money came in after the order's invoice was approved: it is not on that invoice, and an approved one can't change. */
export async function tellExtraNotInvoiced(orderId: string, p: { code: string; amount: number; reason: string }) {
  try {
    const [row] = await getDb().select({ id: v.id, number: v.number, code: o.code }).from(v).innerJoin(o, eq(o.id, v.orderId))
      .where(and(eq(v.orderId, orderId), eq(v.kind, "invoice"), eq(v.status, "approved"), eq(v.closed, false))).limit(1);
    if (!row) return;
    const link = await adminLink(`/admin/invoices/${row.id}`);
    await tellTeam("invoices", {
      subject: `Extra payment not on the invoice: order ${row.code}, ${rupees(p.amount)}`,
      text: [`The customer of order ${row.code} paid ${rupees(p.amount)} more (${p.code}): ${p.reason}`, "", `Invoice ${row.number} was already approved, so this payment is not on it. Credit that invoice in full and make a new one, or invoice the extra amount in your accounts.`, openIt(link)].join("\n"),
    }, orderId);
  } catch (err) {
    log("warn", "extra payment reminder not sent", { orderId, err: String(err) });
  }
}

/** An invoice can be printed now: to Dispatch, when a parcel of its order waits there for it. */
async function tellDispatchInvoice(row: Row) {
  try {
    const [job] = await getDb().select({ code: o.code, name: o.contactName }).from(j).innerJoin(o, eq(o.id, j.orderId)).where(and(eq(j.orderId, row.orderId), eq(j.stage, "dispatch"), ne(o.status, "cancelled"))).limit(1);
    if (!job) return;
    const link = await adminLink("/admin/production/dispatch");
    await tellTeam("production", {
      subject: `Dispatch: invoice ready for order ${job.code}`,
      text: [`Invoice ${row.number} of order ${job.code} (${job.name}) is approved.`, "", "Print it on the job and send it with the parcel.", link ? `Open it: ${link}` : "Open it in the admin panel under Production."].join("\n"),
    }, row.orderId, { also: await stageTeam("dispatch") });
  } catch (err) {
    log("warn", "invoice email to dispatch not sent", { id: row.id, err: String(err) });
  }
}

/** The order was cancelled or money went back after its invoice was approved: a credit note is needed. */
export async function tellCreditNeeded(orderId: string, why: string) {
  try {
    const [row] = await getDb().select({ id: v.id, number: v.number, total: v.total, code: o.code }).from(v).innerJoin(o, eq(o.id, v.orderId))
      .where(and(eq(v.orderId, orderId), eq(v.kind, "invoice"), eq(v.status, "approved"), eq(v.closed, false))).limit(1);
    if (!row) return;
    const link = await adminLink(`/admin/invoices/${row.id}`);
    await tellTeam("invoices", {
      subject: `Credit note needed? Invoice ${row.number}, order ${row.code}`,
      text: [`${why}`, "", `Its invoice ${row.number} of ${rupees(row.total)} is already approved. Check whether it needs a credit note.`, openIt(link)].join("\n"),
    }, orderId);
  } catch (err) {
    log("warn", "credit note reminder not sent", { orderId, err: String(err) });
  }
}

/* ---------- what the accountant does ---------- */

const PartyInput = z.object({ name: text(160), address: text(600), city: text(120), pincode: text(10), state: text(2) });
export const DraftInput = z.object({
  version: z.number().int(),
  buyer: PartyInput.extend({ gstin: Gstin }), ship: PartyInput, placeOfSupply: text(2),
  /** only what may be corrected; prices and GST rates always come from the order */
  lines: z.array(z.object({ description: text(500).refine(Boolean, "Each line needs a description."), hsn: text(8), unit: text(10).toUpperCase(), qty: z.number({ error: "Enter a quantity on every line." }).int("Quantities are whole numbers.").min(0).max(10_000_000) })).max(100),
});

async function lockInvoice(tx: Tx, id: string) {
  const [at] = await tx.select({ orderId: v.orderId }).from(v).where(eq(v.id, z.uuid().parse(id))).limit(1);
  if (!at) throw notFound("No such invoice.");
  const order = await lockOrder(tx, at.orderId); // always the order first, so two actions can't wait for each other
  const [row] = await tx.select().from(v).where(eq(v.id, id)).for("update");
  return { order, row };
}
const same = (row: Row, version: number) => { if (row.version !== version) throw badRequest("Someone else changed this invoice. Reload the page."); };
const open = (row: Row) => { if (row.status === "approved" || !row.draft) throw badRequest("This invoice is already approved, so it can’t be changed. Make a credit note instead."); };

export async function saveDraft(id: string, input: z.infer<typeof DraftInput>, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    open(row); same(row, input.version);
    if (input.lines.length !== row.draft!.lines.length) throw badRequest("Someone else changed this invoice. Reload the page.");
    const draft: InvoiceDraft = { buyer: input.buyer, ship: input.ship, placeOfSupply: input.placeOfSupply, lines: row.draft!.lines.map((l, i) => ({ ...l, ...input.lines[i] })) };
    const [extras, setup] = [await paidExtras(tx, order.id), await getInvoiceSetup(tx)];
    await tx.update(v).set({ draft, version: row.version + 1, ...figures(draft, setup, chargedFor(order, extras)), updatedAt: new Date() }).where(eq(v.id, id));
    await audit(admin, "invoice.edit", order.code, row.draft, draft);
  });
}

/** Makes the draft again from the order as it is now, and puts it back with the accountant. */
export async function redoDraft(id: string, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    open(row);
    const [extras, setup] = [await paidExtras(tx, order.id), await getInvoiceSetup(tx)];
    const draft = await draftOf(order, extras, setup), back = row.status === "sent_back";
    await tx.update(v).set({ draft, source: sourceOf(order, extras), status: "draft", backNote: null, version: row.version + 1, ...figures(draft, setup, chargedFor(order, extras)), updatedAt: new Date() }).where(eq(v.id, id));
    if (back) await addEvent(tx, order, "Invoice sent to the accountant again", admin.id);
    await audit(admin, "invoice.redo", order.code, row.draft, draft);
    return { back };
  });
}

export async function sendBack(id: string, version: number, note: string, admin: Admin) {
  await getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    open(row); same(row, version);
    await tx.update(v).set({ status: "sent_back", backNote: note, version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    await addEvent(tx, order, `Invoice sent back by the accountant: ${note}`, admin.id);
    await audit(admin, "invoice.back", order.code, undefined, { note });
  });
}

const sellerOf = (s: InvoiceSetup): FinalInvoice["seller"] => ({ name: s.name, address: s.address, gstin: s.gstin, extra: s.extra, bank: s.bank, terms: s.terms, signatory: s.signatory });
const amounts = (t: Totals) => ({ taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total });

const indiaDate = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }); // dd/mm/yyyy, as in the e-invoice

/* ---------- registering with the government ---------- */

const NOT_NOW = "The government’s e-invoice system does not answer. Nothing is approved. Try again in a few minutes, or switch automatic registration off in Invoice setup and do it by hand.";

/** Signed in and ready, before anything is locked. Null: switched off, or a customer without a GSTIN. */
async function portalFor(id: string): Promise<Portal | null> {
  const [row] = await getDb().select({ gstin: sql<string>`coalesce(${v.final}, ${v.draft}) -> 'buyer' ->> 'gstin'`, seller: sql<string | null>`${v.final} -> 'seller' ->> 'gstin'` }).from(v).where(eq(v.id, z.uuid().parse(id))).limit(1);
  const portal = row?.gstin ? await getPortal() : null;
  if (portal) await openPortal(portal, row.seller ?? (await getInvoiceSetup()).gstin);
  return portal;
}

type Issued = { kind: InvoiceKind; number: string; at: Date; final: FinalInvoice; against?: { number: string; at: Date } };
/**
 * The columns to save after asking the government. Refused: throws the reason. No answer: it may be registered, so the
 * number is kept and retryIrns asks again.
 */
async function registerNow(portal: Portal, setup: InvoiceSetup, d: Issued) {
  const date = indiaDate(d.at), f = d.final;
  const body = eInvoiceBody({ kind: d.kind, number: d.number, date, final: f, seller: setup, against: d.against && { number: d.against.number, date: indiaDate(d.against.at) } });
  try {
    const e = await register(portal, body, { kind: d.kind, number: d.number, date, seller: f.seller.gstin, buyer: f.buyer.gstin, total: f.totals.total });
    return { irn: e.irn, irnAck: e.ack, irnAckAt: e.ackAt, irnQr: e.qr, irnError: null, irnTriedAt: null };
  } catch (err) {
    if (!(err instanceof NoAnswer)) throw err;
    return { irnError: "The government’s e-invoice system did not answer.", irnTriedAt: new Date() };
  }
}

/** Asks for the number of a document that is already approved: the button on its page, and retryIrns. */
export async function registerSaved(id: string, admin: Admin | null): Promise<{ ok: boolean; message: string }> {
  let portal: Portal | null = null, stopped: string | null = null;
  try {
    portal = await portalFor(id);
    if (!portal) throw badRequest("Automatic registration is off. Set it up in Invoice setup, or add the number by hand.");
  } catch (err) {
    if (err instanceof NoAnswer) return { ok: false, message: "The government’s e-invoice system does not answer. Try again in a few minutes." };
    if (!(err instanceof AppError)) throw err;
    stopped = err.message;
  }
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    if (row.irn) return { ok: true, message: `${row.number} already has its e-invoice number.` };
    if (!needsIrn(row)) throw badRequest("Only an approved invoice or credit note of a customer with a GSTIN gets an e-invoice number.");
    let set: Partial<Row> & { irnError: string | null };
    try {
      if (!portal) throw badRequest(stopped!);
      const [inv] = row.invoiceId ? await tx.select({ number: v.number, at: v.issuedAt }).from(v).where(eq(v.id, row.invoiceId)) : [];
      set = await registerNow(portal, await getInvoiceSetup(tx), { kind: row.kind, number: row.number!, at: row.issuedAt!, final: row.final!, against: inv && { number: inv.number!, at: inv.at! } });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      set = { irnError: err.message, irnTriedAt: null }; // a clear no: asking again by itself would not help
    }
    await tx.update(v).set({ ...set, version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    if (!set.irn) return { ok: false, message: set.irnTriedAt ? `${set.irnError} The site asks again every few minutes.` : set.irnError! };
    await addEvent(tx, order, `${row.number} registered with the government`, admin?.id ?? null);
    if (admin) await audit(admin, "invoice.irn", order.code, undefined, { number: row.number, irn: set.irn });
    return { ok: true, message: `${row.number} is registered with the government.` };
  });
}

/** Every few minutes: documents the government's system gave no answer for. After 3 days it can't be asked any more. */
export async function retryIrns(now: Date) {
  const waiting = await getDb().select({ id: v.id }).from(v)
    .where(and(waitsForIrn, lt(v.irnTriedAt, new Date(now.getTime() - 4 * 60_000)), gte(v.issuedAt, new Date(now.getTime() - 3 * 86400_000)))).orderBy(asc(v.issuedAt)).limit(5);
  for (const { id } of waiting) {
    const r = await registerSaved(id, null);
    if (r.ok) { await sendToCustomer(id, null); continue; }
    const x = await invoiceView(id);
    if (!x || x.row.irn || x.row.irnTriedAt) continue;
    await tellTeam("invoices", {
      subject: `Not registered with the government: ${x.row.number}, order ${x.order.code}`,
      text: [`${x.row.number} is approved, but the government’s e-invoice system refused it, so the customer has not got it yet.`, "", r.message, "", openIt(await adminLink(`/admin/invoices/${id}`))].join("\n"),
    }, x.order.id);
  }
}

/** The registered name and address behind a GSTIN, to fill in "Bill to". */
export async function businessOf(gstin: string) {
  if (!isValidGstin(gstin)) throw badRequest("This GSTIN is not valid. Check each character.");
  const portal = await getPortal();
  if (!portal) throw badRequest("Set up the government e-invoice portal in Invoice setup first.");
  try { return await lookupBusiness(portal, gstin); } catch (err) { throw noAnswerAs(err, "The GST records do not answer. Try again in a few minutes."); }
}

/** Refuses a draft that can't become an invoice yet. */
function ready(row: Row, order: Order, extras: Extra[], setup: InvoiceSetup, own: boolean) {
  if (order.status === "cancelled") throw badRequest("This order is cancelled, so it needs no invoice.");
  if (row.status !== "draft") throw badRequest("This invoice was sent back to the team. It can be approved once they send it again.");
  if (row.source !== sourceOf(order, extras)) throw badRequest("The order changed after this draft was made. Press “Read the order again” first.");
  const missing = setupMissing(setup, own), problems = draftProblems(row.draft!, own);
  if (missing.length) throw badRequest(`Fill in the ${missing.join(", ")} in Invoice setup first.`);
  if (problems.length) throw badRequest(problems[0]);
}

/** Gives the next number and freezes the document. The customer's email goes out after this (sendToCustomer). */
export async function approve(id: string, version: number, admin: Admin) {
  const portal = await portalFor(id).catch(err => { throw noAnswerAs(err, NOT_NOW); });
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    open(row); same(row, version);
    if (!portal && row.draft!.buyer.gstin) throw badRequest("This customer has a GSTIN: make the invoice in your own accounts and upload its PDF.");
    const extras = await paidExtras(tx, order.id), setup = await getInvoiceSetup(tx), draft = row.draft!;
    ready(row, order, extras, setup, false);
    const problems = portal && draft.buyer.gstin ? eInvoiceProblems(draft, setup) : [];
    if (problems.length) throw badRequest(problems[0]);
    const now = new Date(), fy = financialYear(now), next = await lockNumbers(tx, fy), seq = next.invoice, number = numberFrom(setup.invoiceFormat, fy, seq);
    const { lines, totals } = computeInvoice(draft, setup.gstin.slice(0, 2), chargedFor(order, extras));
    const final: FinalInvoice = { seller: sellerOf(setup), buyer: draft.buyer, ship: draft.ship, placeOfSupply: draft.placeOfSupply, lines, totals, order: { code: order.code, date: day(order.placedAt) } };
    const gov = portal && draft.buyer.gstin ? await registerNow(portal, setup, { kind: "invoice", number, at: now, final }) : {};
    await tx.update(v).set({ ...gov, status: "approved", final, fy, seq, number, issuedAt: now, ...amounts(totals), backNote: null, approvedBy: admin.id, approvedByName: admin.name || admin.email, version: row.version + 1, updatedAt: now }).where(eq(v.id, id));
    await saveNumbers(tx, fy, { ...next, invoice: seq + 1 }, admin.id);
    await addEvent(tx, order, `Invoice ${number} approved: ${rupees(totals.total)}`, admin.id);
    await audit(admin, "invoice.approve", order.code, undefined, { number, ...totals });
    return { id, number };
  });
}

/* ---------- made in the company's own accounts, and uploaded ---------- */

export const MAX_OWN_PDF = 3 * 1024 * 1024;
const OwnFields = {
  version: z.number().int(),
  number: z.string().trim().toUpperCase().regex(/^[A-Z0-9/-]{1,16}$/, "Enter the number as it is on the PDF: up to 16 letters, digits, - and /."),
  date: z.iso.date("Enter the date on the PDF."),
};
export const OwnInput = z.object(OwnFields);
type Own = { number: string; date: string; pdf: Buffer };
const isoDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // yyyy-mm-dd

/** Checks the typed number, date and file. `notBefore`: the order, or the invoice a credit note is against. */
async function checkOwn(tx: Tx, own: Own, setup: InvoiceSetup, notBefore: Date, id?: string) {
  if (!own.pdf.subarray(0, 1024).includes("%PDF-")) throw badRequest("This file is not a PDF. Upload the PDF of the invoice.");
  const now = new Date(), today = isoDay(now);
  if (own.date > today) throw badRequest("The date is in the future. Enter the date on the PDF.");
  if (own.date < isoDay(notBefore)) throw badRequest(`The date can’t be before ${day(notBefore)}. Enter the date on the PDF.`);
  if ([setup.invoiceFormat, setup.creditFormat].some(f => fitsFormat(own.number, f))) throw badRequest("The website gives numbers that look like this one to its own invoices. In Invoice setup, give the website’s numbers a letter of their own first, for example INV/{fy}/W{number}.");
  const [taken] = await tx.select({ id: v.id, code: o.code }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(and(eq(v.number, own.number), id ? ne(v.id, id) : undefined)).limit(1);
  if (taken) throw badRequest(`${own.number} is already used on order ${taken.code}. Check the number.`);
  const issuedAt = own.date === today ? now : new Date(`${own.date}T12:00:00+05:30`);
  return { own: true, number: own.number, issuedAt, fy: financialYear(issuedAt) };
}
async function keepFile(tx: Tx, invoiceId: string, pdf: Buffer, admin: Admin) {
  const file = { size: pdf.length, sha256: sha256(pdf), data: pdf, uploadedBy: admin.id, createdAt: new Date() };
  await tx.insert(schema.invoiceFiles).values({ invoiceId, ...file }).onConflictDoUpdate({ target: schema.invoiceFiles.invoiceId, set: file });
  return file.sha256;
}

/** The accountant made the invoice of a customer with a GSTIN in the company's own accounts: its PDF and number take the place of the draft. */
export async function approveOwn(id: string, input: z.infer<typeof OwnInput>, pdf: Buffer, admin: Admin) {
  if (await portalOn()) throw badRequest("Invoices are registered with the government automatically now. Reload the page and approve this one there.");
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    open(row); same(row, input.version);
    const extras = await paidExtras(tx, order.id), setup = await getInvoiceSetup(tx), draft = row.draft!;
    if (!draft.buyer.gstin) throw badRequest("This customer has no GSTIN, so the website makes the invoice. Approve it instead.");
    ready(row, order, extras, setup, true);
    const typed = await checkOwn(tx, { ...input, pdf }, setup, order.placedAt);
    const { lines, totals } = computeInvoice(draft, setup.gstin.slice(0, 2), chargedFor(order, extras));
    const final: FinalInvoice = { seller: sellerOf(setup), buyer: draft.buyer, ship: draft.ship, placeOfSupply: draft.placeOfSupply, lines, totals, order: { code: order.code, date: day(order.placedAt) } };
    await tx.update(v).set({ ...typed, status: "approved", final, ...amounts(totals), backNote: null, approvedBy: admin.id, approvedByName: admin.name || admin.email, version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    const sha = await keepFile(tx, id, pdf, admin);
    await addEvent(tx, order, `Invoice ${typed.number} uploaded: ${rupees(totals.total)}`, admin.id);
    await audit(admin, "invoice.upload", order.code, undefined, { number: typed.number, date: input.date, sha256: sha, ...totals });
    return { id, number: typed.number };
  });
}

/** The wrong PDF, number or date was uploaded. */
export async function correctOwn(id: string, input: z.infer<typeof OwnInput>, pdf: Buffer, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    if (!row.own || row.status !== "approved") throw badRequest("Only an uploaded invoice or credit note can be replaced.");
    same(row, input.version);
    const [against] = row.invoiceId ? await tx.select({ at: v.issuedAt }).from(v).where(eq(v.id, row.invoiceId)) : [];
    const typed = await checkOwn(tx, { ...input, pdf }, await getInvoiceSetup(tx), against?.at ?? order.placedAt, id);
    const sameDay = isoDay(row.issuedAt!) === input.date;
    if ((typed.number !== row.number || !sameDay) && (await creditsOf(tx, id)).length) throw badRequest("A credit note already names this invoice, so its number and date can’t be changed.");
    await tx.update(v).set({ number: typed.number, ...(!sameDay && { issuedAt: typed.issuedAt, fy: typed.fy }), version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    const sha = await keepFile(tx, id, pdf, admin);
    await addEvent(tx, order, `${row.kind === "invoice" ? "Invoice" : "Credit note"} ${typed.number} uploaded again`, admin.id);
    await audit(admin, "invoice.reupload", order.code, { number: row.number, date: isoDay(row.issuedAt!) }, { number: typed.number, date: input.date, sha256: sha });
    return { id, number: typed.number };
  });
}

export const CreditFields = z.object({
  version: z.number().int(), reason: text(300).min(3, "Write why the credit note is made."),
  input: z.discriminatedUnion("how", [
    z.object({ how: z.literal("all") }),
    z.object({ how: z.literal("pouches"), qty: z.array(z.number({ error: "Enter a quantity on every line, or 0." }).int("Quantities are whole numbers.").min(0)).max(100) }),
    z.object({ how: z.literal("amount"), amount: z.number({ error: "Enter the amount to credit." }).int().positive("Enter the amount to credit.") }),
  ]),
});
export const OwnCreditInput = CreditFields.extend(OwnFields);

const creditsOf = (db: Db, invoiceId: string) => db.select().from(v).where(and(eq(v.invoiceId, invoiceId), eq(v.kind, "credit_note"))).orderBy(asc(v.issuedAt));

/** A credit note against an approved invoice. No money moves here: a refund is made in the Razorpay dashboard. */
export async function makeCredit(id: string, { version, reason, input }: z.infer<typeof CreditFields>, admin: Admin, own?: Own) {
  const portal = own ? null : await portalFor(id).catch(err => { throw noAnswerAs(err, NOT_NOW.replace("approved", "made")); });
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    if (row.kind !== "invoice" || row.status !== "approved" || !row.final) throw badRequest("Only an approved invoice can be credited.");
    same(row, version);
    if (row.own !== !!own) throw badRequest(row.own ? "This invoice was uploaded, so upload its credit note too." : "The website made this invoice, so it makes the credit note too.");
    const earlier = await creditsOf(tx, id);
    let c: ReturnType<typeof creditLines>;
    try { c = creditLines(row.final, earlier.map(e => e.final!), input as CreditInput); } catch (e) { throw badRequest((e as Error).message); }
    const setup = await getInvoiceSetup(tx), now = new Date(), fy = financialYear(now), next = await lockNumbers(tx, fy), seq = next.credit_note;
    const typed = own && await checkOwn(tx, own, setup, row.issuedAt!), number = typed?.number ?? numberFrom(setup.creditFormat, fy, seq);
    // the same company and customer details as on the invoice it corrects
    const final: FinalInvoice = { ...row.final, seller: { ...row.final.seller, bank: "", terms: "" }, lines: c.lines, totals: c.totals, corrects: { number: row.number!, date: day(row.issuedAt!), reason, from: c.from } };
    const gov = portal && !own ? await registerNow(portal, setup, { kind: "credit_note", number, at: now, final, against: { number: row.number!, at: row.issuedAt! } }) : {};
    const [made] = await tx.insert(v).values({ ...gov, kind: "credit_note", orderId: order.id, invoiceId: id, status: "approved", final, ...(typed ?? { fy, seq, number, issuedAt: now }), ...amounts(c.totals), approvedBy: admin.id, approvedByName: admin.name || admin.email }).returning({ id: v.id });
    if (own) await keepFile(tx, made.id, own.pdf, admin);
    await tx.update(v).set({ closed: c.closes, version: row.version + 1, updatedAt: now }).where(eq(v.id, id));
    if (!own) await saveNumbers(tx, fy, { ...next, credit_note: seq + 1 }, admin.id);
    await addEvent(tx, order, `Credit note ${number} against invoice ${row.number}: ${rupees(c.totals.total)}. ${reason}`, admin.id);
    await audit(admin, "invoice.credit", order.code, undefined, { number, invoice: row.number, reason, ...c.totals });
    return { id: made.id, number };
  });
}

/** Adds the e-invoice number and QR code the accountant got from the government. Only the ones that belong to this document are taken. */
export async function saveIrn(id: string, version: number, text: string, admin: Admin) {
  return getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    if (row.irn) throw badRequest("The e-invoice number is already saved. Reload the page.");
    if (!needsIrn(row)) throw badRequest("Only an approved invoice or credit note of a customer with a GSTIN gets an e-invoice number.");
    same(row, version);
    const f = row.final!;
    const e = readEInvoice(text, { kind: row.kind, number: row.number!, date: indiaDate(row.issuedAt!), seller: f.seller.gstin, buyer: f.buyer.gstin, total: row.total });
    await tx.update(v).set({ irn: e.irn, irnAck: e.ack, irnAckAt: e.ackAt, irnQr: e.qr, irnError: null, irnTriedAt: null, version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    await addEvent(tx, order, `E-invoice number added to ${row.number}`, admin.id);
    await audit(admin, "invoice.irn", order.code, undefined, { number: row.number, irn: e.irn });
    return { number: row.number! };
  });
}

/** The e-way bill number is printed on the invoice that travels with the goods. Empty takes it off again. */
export async function saveEwayBill(id: string, version: number, ewayBill: string, admin: Admin) {
  await getDb().transaction(async tx => {
    const { order, row } = await lockInvoice(tx, id);
    if (row.kind !== "invoice" || row.status !== "approved") throw badRequest("Approve the invoice first.");
    same(row, version);
    await tx.update(v).set({ ewayBill: ewayBill || null, version: row.version + 1, updatedAt: new Date() }).where(eq(v.id, id));
    await audit(admin, "invoice.eway", order.code, { ewayBill: row.ewayBill }, { ewayBill });
  });
}

/** Emails an approved invoice or credit note to the customer. `force`: the accountant pressed Send again. */
export async function sendToCustomer(id: string, adminId: string | null, force = false): Promise<{ ok: boolean; message: string; waits?: boolean; registered?: boolean }> {
  const db = getDb();
  const [row] = await db.select().from(v).where(and(eq(v.id, z.uuid().parse(id)), eq(v.status, "approved"))).limit(1);
  if (!row?.final) throw notFound("No such invoice.");
  if (needsIrn(row)) return { ok: false, waits: true, message: row.irnTriedAt ? `${row.irnError} The site asks again every few minutes, and then emails the customer.` : "It needs its e-invoice number (IRN) first. It goes to the customer after that." };
  const told = force || row.kind !== "invoice" ? null : tellDispatchInvoice(row);
  let sent: Awaited<ReturnType<typeof mailInvoice>>;
  try {
    const content = await pdfOf(row);
    sent = await mailInvoice(EVENT[row.kind], row.orderId, { number: row.number!, amount: rupees(row.total), invoice: row.final.corrects?.number ?? "", reason: row.final.corrects?.reason ?? "" },
      { filename: fileName(row), content }, { force, actorId: adminId });
  } catch (err) {
    log("error", "invoice email not made", { id, err: err instanceof Error ? err.stack : String(err) });
    sent = { ok: false, error: "The PDF could not be made." };
  }
  await told;
  await db.update(v).set(sent.ok ? { emailedAt: new Date(), emailError: null } : { emailError: sent.error.slice(0, 500) }).where(eq(v.id, id));
  return sent.ok ? { ok: true, message: "Sent to the customer.", registered: !!row.irn } : { ok: false, message: sent.error };
}

/* ---------- PDFs ---------- */

export const fileName = (row: Pick<Row, "kind" | "number">) => `${row.kind === "invoice" ? "Invoice" : "Credit-note"}-${row.number ?? "draft"}.pdf`.replace(/[^\w.-]+/g, "-");

export async function pdfOf(row: Pick<Row, "id" | "own" | "kind" | "status" | "number" | "issuedAt" | "final" | "irn" | "irnAck" | "irnAckAt" | "irnQr" | "ewayBill">, copies: Copy[] = ["Original for recipient"]): Promise<Buffer> {
  if (row.own) return (await getDb().select({ data: schema.invoiceFiles.data }).from(schema.invoiceFiles).where(eq(schema.invoiceFiles.invoiceId, row.id)))[0].data;
  const e = row.irn && row.irnQr ? { irn: row.irn, ack: row.irnAck, ackAt: row.irnAckAt, qr: row.irnQr } : null;
  return invoicePdf({ ...row.final!, kind: row.kind, number: row.number!, date: day(row.issuedAt!), e, ewayBill: row.ewayBill }, row.kind === "invoice" ? copies : [null], needsIrn(row) ? "NOT VALID YET: WAITING FOR THE E-INVOICE NUMBER (IRN)" : "");
}

/** What the invoice will look like, marked as a draft. */
async function previewOf(x: NonNullable<Awaited<ReturnType<typeof invoiceView>>>) {
  return invoicePdf({ kind: "invoice", number: "", date: day(new Date()), seller: sellerOf(x.setup), buyer: x.draft!.buyer, ship: x.draft!.ship, placeOfSupply: x.draft!.placeOfSupply, ...x.computed!, order: { code: x.order.code, date: day(x.order.placedAt) } }, [null], "DRAFT: NOT A TAX INVOICE");
}

/** The PDF for the admin panel. `approvedOnly`: Dispatch prints it to go with the parcel, but sees no drafts. */
export async function adminPdf(id: string, { three = false, approvedOnly = false } = {}) {
  const x = await invoiceView(id);
  if (!x || (approvedOnly && (x.row.status !== "approved" || needsIrn(x.row)))) return null;
  const pdf = x.row.status === "approved" ? await pdfOf(x.row, three ? ["Original for recipient", "Duplicate for transporter", "Triplicate for supplier"] : undefined) : await previewOf(x);
  return { name: fileName(x.row), pdf };
}

/** An approved invoice or credit note for the customer it belongs to, looked up by the mobile they signed in with. */
export async function customerPdf(id: string, mobile: string) {
  const [x] = await getDb().select({ row: v }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(and(eq(v.id, z.uuid().parse(id)), eq(v.status, "approved"), eq(o.mobile, mobile))).limit(1);
  return x && !needsIrn(x.row) ? { name: fileName(x.row), pdf: await pdfOf(x.row) } : null;
}

/* ---------- screens ---------- */

export async function invoiceView(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const db = getDb();
  const [found] = await db.select({ row: v, order: o }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(eq(v.id, id)).limit(1);
  if (!found) return null;
  const { row, order } = found;
  const e = schema.orderEvents;
  const [auto, extras, setup, credits, [against], jobs, refunds] = await Promise.all([
    portalOn(),    paidExtras(db, order.id), getInvoiceSetup(), row.kind === "invoice" ? creditsOf(db, id) : [],
    row.invoiceId ? db.select({ id: v.id, number: v.number }).from(v).where(eq(v.id, row.invoiceId)).limit(1) : [null],
    db.select({ stage: j.stage }).from(j).where(eq(j.orderId, order.id)),
    db.select({ note: e.note }).from(e).where(and(eq(e.orderId, order.id), ilike(e.note, "Refund %"))).orderBy(asc(e.id)),
  ]);
  const draft = row.status === "approved" ? null : row.draft;
  const charged = chargedFor(order, extras);
  /** the accountant makes it in the company's own accounts and uploads the PDF */
  const own = draft ? !auto && !!draft.buyer.gstin : row.own;
  return {
    own,
    /** it is registered with the government by itself */
    auto,
    row, order, draft, setup, credits, against, charged, received: receivedFor(order, extras),
    /** money sent back, as noted on the order */
    refunds: refunds.map(x => x.note),
    computed: draft && computeInvoice(draft, setup.gstin.slice(0, 2) || draft.placeOfSupply, charged),
    problems: draft ? [...draftProblems(draft, own), ...(auto && draft.buyer.gstin ? eInvoiceProblems(draft, setup) : [])] : [], missing: draft ? setupMissing(setup, own) : [],
    /** the order changed after the draft was made */
    stale: !!draft && row.source !== sourceOf(order, extras),
    unfinished: jobs.length > 0 && !jobs.every(x => x.stage === "dispatch" || x.stage === "done"),
    left: row.final && row.kind === "invoice" ? leftOf(row.final, credits.map(c => c.final!)) : null,
  };
}

export const INVOICE_TABS = ["todo", "irn", "sent", "back", "credits", "none"] as const;
export type InvoiceTab = (typeof INVOICE_TABS)[number];
const live = ne(o.status, "cancelled");
/** needsIrn, for the database */
export const waitsForIrn = and(eq(v.status, "approved"), not(v.own), isNull(v.irn), sql`coalesce(${v.final} -> 'buyer' ->> 'gstin', '') <> ''`)!;
const TAB: Record<Exclude<InvoiceTab, "none">, SQL | undefined> = {
  todo: and(eq(v.kind, "invoice"), eq(v.status, "draft"), live),
  back: and(eq(v.kind, "invoice"), eq(v.status, "sent_back"), live),
  irn: waitsForIrn,
  sent: and(eq(v.kind, "invoice"), eq(v.status, "approved"), not(waitsForIrn)),
  credits: eq(v.kind, "credit_note"),
};
/** Made and paid, but without an invoice: orders from before this module, and any whose draft could not be made. */
const notInvoiced = () => {
  const db = getDb();
  const jobs = db.select({ x: sql`1` }).from(j).where(eq(j.orderId, o.id));
  const early = db.select({ x: sql`1` }).from(j).where(and(eq(j.orderId, o.id), or(isNull(j.stage), not(inArray(j.stage, ["dispatch", "done"])))));
  return and(
    inArray(o.paymentStatus, ["paid", "demo_unpaid"]), live,
    notExists(db.select({ x: sql`1` }).from(v).where(and(eq(v.orderId, o.id), eq(v.kind, "invoice"), eq(v.closed, false)))),
    or(and(notExists(jobs), inArray(o.status, ["quality_check", "dispatched", "delivered"])), and(exists(jobs), notExists(early))),
  );
};

/** First and last moment of a month ("2026-12") in India. */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const at = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 1) - 330 * 60000);
  return [at(y, m - 1), at(y, m)] as const;
}
export const currentMonth = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);
export const isMonth = (s: string | undefined): s is string => /^20\d\d-(0[1-9]|1[0-2])$/.test(s ?? "");

export async function listInvoices(p: { tab: InvoiceTab; q?: string; month?: string; limit: number; offset: number }) {
  const db = getDb();
  const like = p.q ? `%${p.q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const byOrder = like ? or(codeLike(like), ilike(o.contactName, like), ilike(o.gstin, like)) : undefined;
  const found = like ? or(byOrder, ilike(v.number, like), sql`coalesce(${v.final}, ${v.draft}) -> 'buyer' ->> 'name' ilike ${like}`) : undefined;
  const issued = p.month && (p.tab === "sent" || p.tab === "credits") ? and(gte(v.issuedAt, monthRange(p.month)[0]), lt(v.issuedAt, monthRange(p.month)[1])) : undefined;
  const count = async (t: Exclude<InvoiceTab, "none">, w?: SQL) => {
    const all = db.select({ n: sql<number>`count(*)::int` }).from(v).$dynamic();
    // every invoice has its order: only a search, and the tabs that leave out cancelled orders, need to look at it
    if (found || t === "todo" || t === "back") all.innerJoin(o, eq(o.id, v.orderId));
    return (await all.where(and(TAB[t], found, w)))[0].n;
  };
  const none = and(notInvoiced(), byOrder);
  const [todo, irn, sent, back, credits, [{ n }]] = await Promise.all([
    count("todo"), count("irn"), count("sent", issued), count("back"), count("credits", issued),
    db.select({ n: sql<number>`count(*)::int` }).from(o).where(none),
  ]);
  const counts: Record<InvoiceTab, number> = { todo, irn, sent, back, credits, none: n };
  if (p.tab === "none") {
    const orders = await db.select({ id: o.id, code: o.code, name: o.contactName, gstin: o.gstin, total: o.total, status: o.status, paymentStatus: o.paymentStatus, placedAt: o.placedAt }).from(o).where(none).orderBy(desc(o.placedAt)).limit(p.limit).offset(p.offset);
    return { counts, rows: [], orders };
  }
  const rows = await db.select({ inv: v, order: { code: o.code, name: o.contactName, email: o.email, status: o.status } }).from(v).innerJoin(o, eq(o.id, v.orderId))
    .where(and(TAB[p.tab], found, issued)).orderBy(p.tab === "todo" ? asc(v.createdAt) : desc(sql`coalesce(${v.issuedAt}, ${v.updatedAt})`)).limit(p.limit).offset(p.offset);
  return { counts, rows, orders: [] };
}

/** What waits for the accountant: drafts to approve, and approved ones without their e-invoice number. */
export async function invoicesWaiting() {
  const n = sql<number>`count(*)::int`;
  const [[todo], [irn]] = await Promise.all([getDb().select({ n }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(TAB.todo), getDb().select({ n }).from(v).where(TAB.irn)]);
  return todo.n + irn.n;
}
/** The same ones, the longest waiting first (Admin → My day). */
export const waitingInvoices = () => getDb().select({ id: v.id, number: v.number, code: o.code, name: o.contactName, at: v.updatedAt }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(or(TAB.todo, TAB.irn)).orderBy(asc(v.updatedAt));

export type InvoiceState = { id: string; status: "draft" | "sent_back" | "approved"; number: string | null; backNote: string | null; waitsForIrn: boolean; total: number; ewayBill: string | null; issuedAt: Date | null };
/** The invoice each order stands on now, for Dispatch and the order page. An order without one is not in the map. */
export async function invoiceStates(orderIds: string[]): Promise<Map<string, InvoiceState>> {
  if (!orderIds.length) return new Map();
  const rows = await getDb().select({ orderId: v.orderId, id: v.id, status: v.status, number: v.number, backNote: v.backNote, waitsForIrn: sql<boolean>`${waitsForIrn}`, total: v.total, ewayBill: v.ewayBill, issuedAt: v.issuedAt }).from(v)
    .where(and(inArray(v.orderId, orderIds), eq(v.kind, "invoice"), eq(v.closed, false)));
  return new Map(rows.map(({ orderId, ...x }) => [orderId, x]));
}
export async function invoicesOfOrder(orderId: string) {
  return getDb().select({ id: v.id, kind: v.kind, status: v.status, number: v.number, total: v.total, closed: v.closed, backNote: v.backNote, issuedAt: v.issuedAt, waitsForIrn: sql<boolean>`${waitsForIrn}` }).from(v).where(eq(v.orderId, orderId)).orderBy(asc(v.createdAt));
}

/** Everything approved in a month, oldest first: the source of the GST Excel file. */
export async function issuedIn(month: string) {
  const [from, to] = monthRange(month);
  return getDb().select({ inv: v, email: o.email }).from(v).innerJoin(o, eq(o.id, v.orderId)).where(and(eq(v.status, "approved"), gte(v.issuedAt, from), lt(v.issuedAt, to))).orderBy(asc(v.kind), asc(v.issuedAt), asc(v.seq));
}
