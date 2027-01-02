import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import EmbeddedPostgres from "embedded-postgres";
import { eq } from "drizzle-orm";
import { isValidGstin } from "../src/lib/gstin";

/**
 * From the accountant's approval to the government and the customer's inbox, on an empty database. The government's
 * system and the email service are stand-ins that answer the way their documentation says; nothing leaves this computer.
 */

// the parts of Next.js that only work inside a running site
const need = createRequire(path.join(process.cwd(), "package.json"));
const noVisitor = async () => { throw new Error("no visitor here"); };
for (const [name, exports] of Object.entries({
  "next/navigation": { redirect: () => { throw new Error("redirect"); } },
  "next/headers": { headers: noVisitor, cookies: noVisitor, draftMode: async () => ({ isEnabled: false }) },
  "next/cache": { cacheLife: () => {}, cacheTag: () => {} },
  "next/server": { after: (f: () => unknown) => f() },
})) need.cache[need.resolve(name)] = { exports, loaded: true } as NodeJS.Module;

const PORT = 55472, dir = mkdtempSync(path.join(tmpdir(), "pwm-gst-"));
process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PORT}/gst`;
process.env.SETTINGS_SECRET = randomBytes(48).toString("base64url");
const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port: PORT, persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });

const gstin = (start: string) => start + [..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"].find(c => isValidGstin(start + c));
const SELLER = gstin("24AAPFU0939F1Z"), BUYER = "27AAPFU0939F1ZV";

/* ---------- the stand-ins ---------- */

type Body = { DocDtls: { Typ: string; No: string; Dt: string }; SellerDtls: Record<string, unknown>; BuyerDtls: Record<string, unknown>; ShipDtls?: unknown; ItemList: Record<string, unknown>[]; ValDtls: Record<string, number>; RefDtls?: unknown };
const books = new Map<string, unknown>();
let sent: Body[] = [], mails: { to: string[]; subject: string; attachments: { filename: string; content: string }[] }[] = [], logins = 0;
/** what the government does with the next documents: takes them in, refuses, says nothing, or takes them in and says nothing */
let mood: "ok" | "refuse" | "down" | "lost" | "expired" = "ok";

const refuse = (code: string, text: string) => ({ code: 200, data: { Data: null, ErrorDetails: [{ ErrorCode: code, ErrorMessage: text }], InfoDtls: null, Status: 0 } });
const reply = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input)), h = new Headers(init?.headers), body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.host === "api.resend.com") { mails.push(body); assert.match(body.text, /\nPouchwale Mini team$/); assert.doesNotMatch(body.html ?? "", /Gujarat Print|Pouchwale team/i); return reply({ id: "1" }); }
  assert.equal(url.origin, "https://api.sandbox.co.in", `nothing else may be called: ${url}`);
  assert.equal(h.get("x-api-key"), "key_live_check");
  if (url.pathname === "/authenticate") return h.get("x-api-secret") === "secret_live_check" ? reply({ code: 200, data: { access_token: "api-token" } }) : reply({ code: 401, message: "Invalid credentials" }, 401);
  if (url.pathname.endsWith("/gstin/search")) return reply({ code: 200, data: { status_cd: "1", data: { lgnm: "CHECK FOODS PRIVATE LIMITED", sts: "Active", pradr: { addr: { flno: "2nd floor", bno: "12", bnm: "", st: "Test Road", loc: "Mumbai", pncd: "400001" } } } } });
  if (url.pathname.endsWith("/tax-payer/authenticate")) {
    logins++;
    assert.equal(h.get("authorization"), "api-token");
    return reply(body.password === "right" ? { code: 200, data: { Status: 1, access_token: `irp-${logins}`, expiry: Date.now() + 6 * 3600_000 } } : refuse("1019", "Incorrect Password"));
  }
  assert.ok(url.pathname.endsWith("/tax-payer/invoice"));
  if (init?.method === "GET") return reply(books.get(url.searchParams.get("document_number")!) ?? refuse("2154", "IRN details are not found"));
  if (mood === "expired") { mood = "ok"; return reply(refuse("1005", "Invalid Token")); }
  if (mood === "down") throw new TypeError("fetch failed");
  if (mood === "refuse") return reply(refuse("3029", "GSTIN is inactive or cancelled"));
  const b = body as Body;
  if (books.has(b.DocDtls.No)) return reply(refuse("2150", "Duplicate IRN"));
  sent.push(b);
  const irn = randomBytes(32).toString("hex");
  const inside = { data: JSON.stringify({ SellerGstin: b.SellerDtls.Gstin, BuyerGstin: b.BuyerDtls.Gstin, DocNo: b.DocDtls.No, DocTyp: b.DocDtls.Typ, DocDt: b.DocDtls.Dt, TotInvVal: b.ValDtls.TotInvVal, Irn: irn }) };
  const qr = ["e30", Buffer.from(JSON.stringify(inside)).toString("base64url"), "c2ln"].join(".");
  const yes = { code: 200, data: { Data: { AckNo: 112410188590033, AckDt: "2026-12-30 17:44:00", Irn: irn, SignedInvoice: "x", SignedQRCode: qr, Status: "ACT" }, ErrorDetails: null, Status: 1 } };
  books.set(b.DocDtls.No, yes);
  if (mood === "lost") throw new DOMException("timed out", "TimeoutError");
  return reply(yes);
};

/* ---------- an order to invoice ---------- */

type Invoices = typeof import("../src/server/invoices");
type Admin = import("../src/server/auth").Admin;
let inv: Invoices, portal: typeof import("../src/server/gst-portal"), db: ReturnType<typeof import("../src/server/db").getDb>, schema: typeof import("../src/server/db").schema, admin: Admin, n = 0;
const read = async (id: string) => (await db.select().from(schema.invoices).where(eq(schema.invoices.id, id)))[0];

/** A paid order of 1,000 pouches with its draft, corrected by the accountant so it can be approved. */
async function draft(buyer = BUYER) {
  n++;
  const [customer] = await db.insert(schema.customers).values({ name: "Asha Test", mobile: `98765432${10 + n}` }).returning();
  const [order] = await db.insert(schema.orders).values({ code: `PWM-90000${n}`, customerId: customer.id, paymentStatus: "paid", items: [{ product: "p", finish: "f", size: "s", qty: 1000, description: "Stand-up pouch \"Matt\" · 1,000 pouches", perPiece: 12, subtotal: 1_234_500, gst: 222_200, shipping: 0, total: 1_456_700 }],
    itemCount: 1, pieces: 1000, subtotal: 1_234_500, gst: 222_200, shipping: 0, total: 1_456_700, contactName: "Asha Test", mobile: customer.mobile, address: "12 Test Road", city: "Mumbai", pincode: "400001", gstin: buyer || null, email: "asha@example.com", acks: [], phoneVerified: true }).returning();
  const id = await inv.makeDraft(order.id, admin), row = await read(id), place = { name: "Check Foods", address: "12 Test Road", city: "Mumbai", pincode: "400001", state: "27" };
  await inv.saveDraft(id, { version: row.version, buyer: { ...place, gstin: buyer }, ship: place, placeOfSupply: "27", lines: row.draft!.lines.map(({ description, hsn, unit, qty }) => ({ description, hsn, unit, qty })) }, admin);
  return { id, version: row.version + 1 };
}
const login = { on: true, apiKey: "key_live_check", apiSecret: "secret_live_check", username: "check_api", password: "right" };

before(async () => {
  await pg.initialise(); await pg.start(); await pg.createDatabase("gst");
  await (await import("../src/server/db/migrate")).migrateAndSeed();
  const d = await import("../src/server/db");
  ({ schema } = d); db = d.getDb();
  inv = await import("../src/server/invoices"); portal = await import("../src/server/gst-portal");
  const [a] = await db.insert(schema.adminUsers).values({ email: "accounts@example.com", name: "Accounts", passwordHash: "x" }).returning();
  admin = { id: a.id, email: a.email, name: a.name } as Admin;
  const { encryptSecret } = await import("../src/server/secrets");
  await db.insert(schema.settings).values({ key: "integrations", value: { email: { enabled: true, provider: "resend", apiKey: encryptSecret("re_check"), from: "shop@example.com", to: "team@example.com", notify: { invoices: true }, routes: { invoices: "accounts@example.com" } } } });
  // what the form shows when it is opened
  const shown = async () => { const { setup, nextInvoice, nextCredit } = await inv.getInvoiceSetupView(); return { ...setup, nextInvoice, nextCredit }; };
  await inv.saveInvoiceSetup(inv.InvoiceSetupInput.parse({ name: "Check Pouches", address: "1 Factory Road\nAhmedabad", extra: "", bank: "", terms: "", signatory: "", gstin: SELLER, city: "Ahmedabad", pincode: "380001", hsn: "392321", shippingHsn: "", unit: "PCS", shippingTaxed: true, invoiceFormat: "INV/{fy}/{number}", creditFormat: "CN/{fy}/{number}", nextInvoice: 1, nextCredit: 1 }), await shown(), admin);
}, { timeout: 120_000 });

after(async () => {
  await (await import("../src/server/db")).getPool().end();
  if (process.platform === "win32") execFileSync("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe", ["stop", "-D", dir, "-m", "fast", "-w"], { stdio: "ignore" });
  else await pg.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
beforeEach(() => { mood = "ok"; sent = []; mails = []; });

const PDF = Buffer.from("%PDF-1.7 the invoice from the accounts"), today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

test("switched off: the accountant uploads the company's own invoice, and the customer gets that PDF", async () => {
  const d = await draft(), own = { version: d.version, number: "SAP/26-27/0452", date: today() };
  const before = (await inv.getInvoiceSetupView()).nextInvoice;
  await assert.rejects(inv.approve(d.id, d.version, admin), /upload its PDF/);
  await assert.rejects(inv.approveOwn(d.id, own, Buffer.from("PK a spreadsheet"), admin), /not a PDF/);
  await assert.rejects(inv.approveOwn(d.id, { ...own, date: "2099-01-01" }, PDF, admin), /in the future/);
  await assert.rejects(inv.approveOwn(d.id, { ...own, date: "2020-01-01" }, PDF, admin), /can’t be before/);
  await assert.rejects(inv.approveOwn(d.id, { ...own, number: "INV/26-27/0007" }, PDF, admin), /letter of their own/);
  assert.equal((await read(d.id)).status, "draft");

  await inv.approveOwn(d.id, own, PDF, admin);
  let row = await read(d.id);
  assert.deepEqual([row.status, row.own, row.number, row.seq, row.total], ["approved", true, own.number, null, 1_456_700]);
  assert.equal((await inv.sendToCustomer(d.id, admin.id)).ok, true);
  const attached = mails[0].attachments.find(a => a.filename.endsWith(".pdf"));
  assert.ok(mails[0].to[0] === "asha@example.com" && attached?.filename === "Invoice-SAP-26-27-0452.pdf" && attached.content === PDF.toString("base64"));
  const [{ mobile }] = await db.select({ mobile: schema.orders.mobile }).from(schema.orders).where(eq(schema.orders.id, row.orderId));
  assert.deepEqual((await inv.customerPdf(d.id, mobile))?.pdf, PDF);
  assert.equal(await inv.customerPdf(d.id, "9000000000"), null);
  assert.equal((await inv.getInvoiceSetupView()).nextInvoice, before); // the website's own numbers go on as if nothing happened

  // the same number twice; the wrong PDF and number, put right; its credit note
  const other = await draft();
  await assert.rejects(inv.approveOwn(other.id, { ...own, version: other.version }, PDF, admin), /already used/);
  const right = Buffer.from("%PDF-1.7 the right one");
  await inv.correctOwn(d.id, { version: row.version, number: "SAP/26-27/0453", date: today() }, right, admin);
  row = await read(d.id);
  assert.deepEqual([row.number, (await inv.adminPdf(d.id))?.pdf], ["SAP/26-27/0453", right]);
  const credit = { version: row.version, reason: "Price reduction", input: { how: "amount" as const, amount: 100_000 } };
  await assert.rejects(inv.makeCredit(d.id, credit, admin), /upload its credit note too/);
  const c = await inv.makeCredit(d.id, credit, admin, { number: "SAPCN/26-27/0009", date: today(), pdf: PDF });
  const note = await read(c.id);
  assert.deepEqual([note.own, note.seq, note.number, note.total], [true, null, "SAPCN/26-27/0009", 100_000]);
  assert.equal((await inv.listInvoices({ tab: "irn", limit: 10, offset: 0 })).counts.irn, 0);
  assert.equal(sent.length, 0);
  await assert.rejects(db.update(schema.invoices).set({ total: 1 }).where(eq(schema.invoices.id, d.id))); // still frozen
});

test("switched off: a customer without a GSTIN still gets the website's invoice, and can't be given an uploaded one", async () => {
  const d = await draft("");
  await assert.rejects(inv.approveOwn(d.id, { version: d.version, number: "SAP/26-27/0460", date: today() }, PDF, admin), /no GSTIN/);
  await inv.approve(d.id, d.version, admin);
  const row = await read(d.id);
  assert.deepEqual([row.own, (await inv.sendToCustomer(d.id, admin.id)).ok], [false, true]);
  await assert.rejects(db.update(schema.invoices).set({ number: "X" }).where(eq(schema.invoices.id, d.id)));
  const file = await (await import("../src/server/invoice-excel")).gstFile(today().slice(0, 7));
  assert.ok(file.length > 1000);
});

test("the login: checked before it is switched on, and kept encrypted", async () => {
  await assert.rejects(portal.savePortal({ ...login, password: "wrong" }, await portal.portalView(), SELLER, admin), /Incorrect Password \(1019\)/);
  await assert.rejects(portal.savePortal({ ...login, apiSecret: "wrong" }, await portal.portalView(), SELLER, admin), /Invalid credentials/);
  await assert.rejects(portal.savePortal({ ...login, apiKey: "key_test_1" }, await portal.portalView(), SELLER, admin), /test key/);
  assert.equal(await portal.portalOn(), false);
  await portal.savePortal(login, await portal.portalView(), SELLER, admin);
  assert.equal(await portal.portalOn(), true);
  const saved = JSON.stringify(await db.select().from(schema.settings).where(eq(schema.settings.key, "gst_portal")));
  for (const s of ["key_live_check", "secret_live_check", "right"]) assert.ok(!saved.includes(s), "a key is readable in the database");
  assert.ok(!JSON.stringify(await portal.portalView()).includes("live_check"));
});

test("approve: registered with the government, then emailed to the customer", async () => {
  const d = await draft(), before = logins;
  const { number } = await inv.approve(d.id, d.version, admin);
  const row = await read(d.id);
  assert.match(row.irn ?? "", /^[0-9a-f]{64}$/);
  assert.deepEqual([row.irnAck, row.irnError, logins - before], ["112410188590033", null, 0]); // the login is used again
  const b = sent[0];
  assert.deepEqual([b.DocDtls.Typ, b.DocDtls.No, b.SellerDtls.Gstin, b.SellerDtls.Pin, b.SellerDtls.Stcd, b.BuyerDtls.Gstin, b.BuyerDtls.Pos, b.BuyerDtls.Pin], ["INV", number, SELLER, 380001, "24", BUYER, "27", 400001]);
  assert.deepEqual(b.ValDtls, { AssVal: 12345, CgstVal: 0, SgstVal: 0, IgstVal: 2222.1, RndOffAmt: -0.1, TotInvVal: 14567 });
  assert.equal(b.ShipDtls, undefined);
  assert.ok(!/["\\\n]/.test(String(b.ItemList[0].PrdDesc)));
  assert.equal(b.SellerDtls.Addr1, "1 Factory Road, Ahmedabad");
  assert.equal((await inv.sendToCustomer(d.id, admin.id)).ok, true);
  assert.deepEqual(mails[0].to, ["asha@example.com"]);
  assert.ok(mails[0].attachments.some(a => a.filename.endsWith(".pdf")));
});

test("refused: nothing is approved, and the number is used for the next one", async () => {
  mood = "refuse";
  const d = await draft();
  await assert.rejects(inv.approve(d.id, d.version, admin), /inactive or cancelled \(3029\)/);
  const row = await read(d.id);
  assert.deepEqual([row.status, row.number], ["draft", null]);
  const last = (await inv.getInvoiceSetupView()).lastInvoice;
  mood = "ok";
  await inv.approve(d.id, d.version, admin);
  assert.equal((await read(d.id)).seq, last + 1);
});

test("an answer that got lost: found again by itself, registered once, then emailed", async () => {
  mood = "lost";
  const d = await draft();
  const { number } = await inv.approve(d.id, d.version, admin);
  let row = await read(d.id);
  assert.deepEqual([row.status, row.irn], ["approved", null]);
  assert.equal((await inv.sendToCustomer(d.id, admin.id)).waits, true);
  mood = "ok";
  await inv.retryIrns(new Date(Date.now() + 5 * 60_000));
  row = await read(d.id);
  assert.match(row.irn ?? "", /^[0-9a-f]{64}$/);
  assert.equal(sent.filter(b => b.DocDtls.No === number).length, 1);
  assert.deepEqual([mails.length, mails[0].to[0]], [1, "asha@example.com"]);
});

test("refused at a later try: the accountant is told once, and it is not asked again by itself", async () => {
  mood = "down";
  const d = await draft();
  await inv.approve(d.id, d.version, admin);
  mood = "refuse";
  for (const m of [5, 10]) await inv.retryIrns(new Date(Date.now() + m * 60_000));
  assert.deepEqual([mails.length, mails[0].to[0]], [1, "accounts@example.com"]);
  assert.match((await read(d.id)).irnError ?? "", /3029/);
  mood = "ok";
  assert.equal((await inv.registerSaved(d.id, admin)).ok, true); // the button on its page
});

test("a login that ran out is renewed; a credit note names its invoice", async () => {
  const d = await draft();
  await inv.approve(d.id, d.version, admin);
  mood = "expired";
  const row = await read(d.id);
  const c = await inv.makeCredit(d.id, { version: row.version, reason: "Price reduction", input: { how: "amount", amount: 100_000 } }, admin);
  assert.ok((await read(c.id)).irn);
  const b = sent.at(-1)!;
  assert.equal(b.DocDtls.Typ, "CRN");
  assert.deepEqual(b.RefDtls, { PrecDocDtls: [{ InvNo: row.number, InvDt: row.issuedAt!.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }) }] });
});

test("a customer without a GSTIN: not registered, emailed at once", async () => {
  mood = "down";
  const d = await draft("");
  await inv.approve(d.id, d.version, admin);
  assert.equal((await inv.sendToCustomer(d.id, admin.id)).ok, true);
  assert.equal(sent.length, 0);
});

test("a number used elsewhere is not taken over", async () => {
  const d = await draft(), next = (await inv.getInvoiceSetupView()).nextInvoice, fy = (await inv.getInvoiceSetupView()).fy;
  books.set(`INV/${fy}/${String(next).padStart(4, "0")}`, [...books.values()][0]);
  await assert.rejects(inv.approve(d.id, d.version, admin), /already registered with the government, with other details/);
  assert.equal((await read(d.id)).status, "draft");
});

test("the registered name and address are read from the GST records", async () => {
  assert.deepEqual(await inv.businessOf(BUYER), { status: "Active", party: { name: "CHECK FOODS PRIVATE LIMITED", address: "2nd floor, 12, Test Road", city: "Mumbai", pincode: "400001", state: "27" } });
});

test("order numbers: the old orders join the ORD series in the order they came in, and it goes on without gaps or doubles", async () => {
  const o = schema.orders, { hasCode, takeCode, saveCodeFormat, getCodeFormats } = await import("../src/server/order-code");
  const all = () => db.select().from(o).orderBy(o.placedAt, o.id);
  const before = await all(), number = (n: number) => `ORD-${String(n).padStart(4, "0")}`;
  assert.ok(before.length > 5 && before.every(x => x.code.startsWith("PWM-")));
  // the renumbering of drizzle/0040, run again on these orders
  const renumber = readFileSync("drizzle/0040_order_series.sql", "utf8").split("--> statement-breakpoint").at(-1)!;
  await db.execute(renumber);
  await db.execute(renumber); // a second time changes nothing
  assert.deepEqual((await all()).map(x => [x.id, x.code, x.oldCode]), before.map((x, i) => [x.id, number(i + 1), x.code]));
  // found by the new number and by the old one
  for (const code of [number(1), before[0].code.toLowerCase()]) assert.deepEqual((await db.select({ id: o.id }).from(o).where(hasCode(code))).map(x => x.id), [before[0].id]);

  // eight orders at the same moment, two of which fail
  const { id: _, oldCode: __, ...copy } = before[0];
  const made = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => db.transaction(async tx => {
    const code = await takeCode(tx, "order");
    await tx.insert(o).values({ ...copy, code });
    if (i % 4 === 1) throw new Error("this order fails");
    return code;
  })));
  assert.deepEqual(made.flatMap(r => (r.status === "fulfilled" ? [r.value] : [])).sort(), [1, 2, 3, 4, 5, 6].map(i => number(before.length + i)));
  // the series goes on after 9999
  const was = (await getCodeFormats()).order;
  await saveCodeFormat("order", { ...was, next: 9999 }, was, admin.id);
  const take = () => db.transaction(tx => takeCode(tx, "order"));
  assert.deepEqual([await take(), await take()], ["ORD-9999", "ORD-10000"]);
});

test("sample kit numbers, and a new format typed in Admin", async () => {
  const { takeCode, saveCodeFormat, getCodeFormats } = await import("../src/server/order-code");
  const take = (kind: "order" | "kit") => db.transaction(tx => takeCode(tx, kind));
  assert.equal(await take("kit"), "DG-KIT-0001");
  // a number that is already on a request is skipped, and can't be the next one
  await db.insert(schema.leads).values([2, 3].map(i => ({ ref: `DG-KIT-000${i}`, kind: "sampleKit", name: "Asha Test", phone: "9876543210" })));
  const was = (await getCodeFormats()).kit;
  await assert.rejects(saveCodeFormat("kit", { ...was, next: 3 }, was, admin.id), /already used/);
  assert.equal(await take("kit"), "DG-KIT-0004");
  // a new format, typed in small letters
  const now = (await getCodeFormats()).order;
  await assert.rejects(saveCodeFormat("order", { ...now, format: "dg-kit-{number}" }, now, admin.id), /different formats/);
  await saveCodeFormat("order", { format: "pouch-{yy}-{number}", digits: 3, next: 1 }, now, admin.id);
  assert.match(await take("order"), /^POUCH-\d\d-001$/);
});

test("customer IDs: the customers there are get C-0001, C-0002, … in the order they came, and one who comes back uses up no number", async () => {
  const c = schema.customers, { customerNo } = await import("../src/lib/customer-no"), { upsertCustomer } = await import("../src/server/store"), { listCustomers, listPayments } = await import("../src/server/queries");
  const all = () => db.select({ id: c.id, number: c.number }).from(c).orderBy(c.createdAt, c.id);
  const before = await all();
  // drizzle/0043 on a database that has customers already, and a second time
  await db.execute('DROP TRIGGER customers_number ON customers; ALTER TABLE customers DROP COLUMN number');
  const migrate = async () => { for (const s of readFileSync("drizzle/0043_customer_numbers.sql", "utf8").split("--> statement-breakpoint")) await db.execute(s); };
  await migrate(); await migrate();
  assert.ok(before.length > 5);
  assert.deepEqual(await all(), before.map((x, i) => ({ id: x.id, number: i + 1 })));

  const come = (mobile: string) => db.transaction(tx => upsertCustomer(tx, mobile, "Asha Test", "order"));
  const first = await come("9000011111");
  for (let i = 0; i < 3; i++) assert.equal(await come("9000011111"), first);
  await Promise.all(["9000011112", "9000011113", "9000011114"].map(come));
  const now = await all(), n = before.length;
  assert.deepEqual(now.slice(n).map(x => x.number).sort((a, b) => a! - b!), [n + 1, n + 2, n + 3, n + 4]);
  assert.deepEqual([customerNo(7), customerNo(12_345), customerNo(null)], ["C-0007", "C-12345", ""]);
  assert.deepEqual((await listCustomers({ q: customerNo(n + 1).toLowerCase() })).rows.map(r => r.customer.id), [first]);
  // and in the list of payments
  const [o] = await db.update(schema.orders).set({ customerId: first, razorpayOrderId: "order_check" }).where(eq(schema.orders.id, (await db.select().from(schema.orders).limit(1))[0].id)).returning();
  assert.deepEqual((await listPayments({ q: customerNo(n + 1) })).rows.map(r => [r.ref, r.customerNumber]), [[o.code, n + 1]]);
});

test("Team emails: a saved tick for call-backs, which are gone, is left out and the list can be saved", async () => {
  const s = schema.settings, { getTeamEmails, saveTeamEmails, TeamEmailsInput, forgetIntegrations } = await import("../src/server/integrations");
  const [{ value }] = await db.select().from(s).where(eq(s.key, "integrations")), all = value as { email: object };
  const people = [{ name: "Sales team", email: "sales@example.com", gets: ["orders", "callback"] }];
  await db.update(s).set({ value: { ...all, email: { ...all.email, people } } }).where(eq(s.key, "integrations"));
  forgetIntegrations();
  const { people: shown, wording } = await getTeamEmails();
  assert.ok(shown[0].gets.includes("orders") && !(shown[0].gets as string[]).includes("callback"));
  await saveTeamEmails(TeamEmailsInput.parse({ people: shown, wording }), { people: shown, wording }, admin.id);
  assert.deepEqual((await getTeamEmails()).people, shown);
});

test("Customer logs: everything one customer did in one list, without the team's own notes and emails", async () => {
  const { listCustomerLogs, listPeople, kindsOf, personOf } = await import("../src/server/customer-logs"), { ADDRESS_CHANGED } = await import("../src/lib/address"), { buildExport } = await import("../src/server/export");
  const mobile = "9000022222", at = (min: number) => new Date(Date.UTC(2026, 11, 1, 6, min)), s = schema;
  const [c] = await db.insert(s.customers).values({ mobile, name: "Log Test" }).returning({ id: s.customers.id });
  const customer = (await db.select().from(s.customers).where(eq(s.customers.id, c.id)))[0];
  const [{ id: _, code: __, oldCode: ___, razorpayOrderId: ____, ...copy }] = await db.select().from(s.orders).limit(1);
  const [o] = await db.insert(s.orders).values({ ...copy, poNumber: null, code: "ORD-LOG1", customerId: customer.id, mobile, total: 684_400 }).returning();
  const ua = "Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36";
  await db.insert(s.customerOtps).values([{ mobile, purpose: "sign_in", result: "sent", wrongTries: 1, verifiedAt: at(1), userAgent: ua, createdAt: at(0) }, { mobile: "9000033333", result: "blocked", createdAt: at(0) }]);
  await db.insert(s.customerSessions).values({ mobile, userAgent: ua, createdAt: at(2), expiresAt: at(9999), revokedAt: at(30) });
  await db.insert(s.journeySteps).values([
    { visitorId: "v1", visitAt: at(3), step: "cart", mobile, device: "mobile", ms: 80_000, firstAt: at(3), lastAt: at(4) },
    { visitorId: "v1", visitAt: at(3), step: "order", mobile, firstAt: at(5), lastAt: at(5) }, { visitorId: "v2", visitAt: at(3), step: "site", firstAt: at(3), lastAt: at(4) }]);
  const event = (min: number, note: string, status = "placed", actorId: string | null = null) => ({ orderId: o.id, status, note, actorId, createdAt: at(min) });
  await db.insert(s.orderEvents).values([
    event(5, "Placed on the website, waiting for the Razorpay payment"), event(6, "Payment failed: Razorpay pay_1 (Card declined)"), event(7, "Payment received: Razorpay pay_2 (confirmed by webhook)"),
    event(8, "Artwork uploaded by the customer: front.pdf (2.0 MB)"), event(9, "Moved by itself, as planned"), event(10, "The customer asked to change the design: bigger logo"), event(11, "Variant 1 approved by the customer. Item code A1, PO 26-27/1"),
    event(12, `${ADDRESS_CHANGED}. Before: a. Now: b`), event(13, "Designer: Asha", "placed", admin.id), event(20, "Payment received: Razorpay pay_3 (confirmed by webhook), but this order is cancelled: check it, then refund or reopen", "cancelled"), event(19, "Cancelled by the team: asked by phone", "cancelled", admin.id)]);
  await db.insert(s.orderChats).values({ orderId: o.id });
  await db.insert(s.orderMessages).values([{ orderId: o.id, fromCustomer: true, author: "Log Test", body: "Is it ready?", clientKey: crypto.randomUUID(), createdAt: at(14) }, { orderId: o.id, fromCustomer: false, author: "Ravi", body: "Yes", clientKey: crypto.randomUUID(), createdAt: at(15) }]);
  await db.insert(s.leads).values({ ref: "DG-KIT-LOG1", kind: "sampleKit", name: "Log Test", phone: mobile, paymentStatus: "paid", amount: 19_900, paidAt: at(17), sentAt: at(18), courier: "Delhivery", awb: "T1", createdAt: at(16) });
  await db.insert(s.customerMessages).values([
    { orderId: o.id, channel: "whatsapp", event: "orderConfirmed", to: mobile, status: "read", createdAt: at(21) }, { channel: "email", event: "kitSent", to: "a@example.com", params: ["DG-KIT-LOG1", "x"], status: "failed", error: "No such address", createdAt: at(22) },
    { orderId: o.id, channel: "team", event: "orders", to: "team@example.com", status: "sent", createdAt: at(23) }]);

  const all = await listCustomerLogs({ mobile });
  assert.deepEqual(all.rows.map(r => r.what).reverse(), ["OTP sent", "Signed in", "Cart", "Order placed", "Payment failed", "Payment received", "Artwork sent", "Asked to change the design", "Design approved", "Delivery address changed",
    "Message from the customer", "Answer from Ravi", "Sample kit asked for", "Sample kit shipping paid", "Sample kit sent", "Order cancelled", "Payment received", "WhatsApp: Order confirmed", "Email: Sample kit sent", "Signed out"]);
  assert.equal(all.total, 20);
  const detail = (what: string) => all.rows.findLast(r => r.what === what)!.detail;
  assert.equal(detail("OTP sent"), "To sign in · Used · 1 wrong try · Chrome on Android");
  assert.equal(detail("Cart"), "Stayed 1 min 20 s · Mobile");
  assert.match(detail("Order placed"), /^₹6,844 · Placed on the website/);
  assert.equal(detail("Email: Sample kit sent"), "Failed · To a@example.com · No such address");
  assert.ok(all.rows.every(r => r.customerId === customer.id && r.customerNumber === customer.number));

  // the filters, the pages and a role that can't open orders
  const { customerNo } = await import("../src/lib/customer-no"), id = customerNo(customer.number);
  for (const q of [mobile, "log test", id.toLowerCase()]) assert.equal((await listCustomerLogs({ q })).total, 20, q);
  assert.equal((await listCustomerLogs({ q: "ord-log1" })).total, 12);
  for (const [kind, n] of [["payment", 4], ["chat", 2], ["signin", 2], ["address", 1], ["message", 2], ["site", 1]] as const) assert.equal((await listCustomerLogs({ mobile, kind })).total, n, kind);
  assert.equal((await listCustomerLogs({ mobile, from: at(21), to: at(22) })).total, 2);
  const pages = (await Promise.all([0, 7, 14].map(offset => listCustomerLogs({ mobile, limit: 7, offset })))).flatMap(p => p.rows.map(r => r.key));
  assert.deepEqual(pages, all.rows.map(r => r.key));
  const few = await listCustomerLogs({ mobile, noOrders: true });
  assert.ok(few.total > 0 && !few.rows.some(r => ["order", "artwork", "address", "chat"].includes(r.kind)));
  assert.deepEqual(await listCustomerLogs({ kind: "chat", noOrders: true }), { rows: [], total: 0 });
  // somebody who only asked for an OTP is listed by the number
  assert.deepEqual((await listCustomerLogs({ q: "9000033333" })).rows.map(r => [r.what, r.customerId]), [["OTP not sent: limit reached", null]]);

  // one line per customer: the last thing they did themselves, and the groups
  const person = async (p: object) => (await listPeople({ q: mobile, ...p }));
  const one = await person({});
  assert.deepEqual(one.rows.map(r => [r.what, r.orders, r.paid, r.failed, r.unpaid, r.messages, r.kits, r.signIns, r.used, r.customerId]), [["Signed out", 1, 2, 1, false, 1, 1, 1, true, customer.id]]);
  assert.deepEqual(one.counts, { everybody: 1, order: 1, failed: 0, artwork: 1, chat: 1, kit: 1, noentry: 0 });
  assert.equal((await listPeople({ q: id })).total, 1);
  assert.equal((await listPeople({ q: "ord-log1", did: "chat" })).total, 1);
  assert.equal((await person({ did: "failed" })).total, 0);
  // until the payment came in they belonged to the customers whose payment failed
  assert.deepEqual([(await person({ did: "failed", to: at(6) })).total, (await person({ to: at(6) })).rows[0].what], [1, "Payment failed"]);
  assert.deepEqual((await person({ noOrders: true })).groups, ["kit", "noentry"]);
  const stranger = (await listPeople({ q: "9000033333", did: "noentry" })).rows[0];
  assert.deepEqual([await personOf(stranger.key), (await personOf(customer.id))?.mobile, await personOf("x' or 1=1")], [{ mobile: "9000033333", id: null, name: null, number: null }, mobile, null]);
  const kinds = await kindsOf({ mobile });
  assert.deepEqual([kinds.payment, kinds.chat, Object.values(kinds).reduce((a, n) => a + n, 0)], [4, 2, 20]);

  const file = await buildExport("logs", { mobile, q: mobile, did: "order", kind: "payment" }), wb = new (await import("exceljs")).default.Workbook();
  await wb.xlsx.readFile(file); rmSync(file, { force: true });
  const [people, entries] = wb.worksheets;
  assert.deepEqual([people.rowCount, people.getRow(2).getCell(2).value, people.getRow(2).getCell(4).value], [2, id, "Signed out"]);
  assert.deepEqual([entries.rowCount, entries.getRow(2).getCell(3).value, entries.getRow(2).getCell(6).value], [5, id, "Paid"]);
});
