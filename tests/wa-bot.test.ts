import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import EmbeddedPostgres from "embedded-postgres";
import { desc, eq, sql } from "drizzle-orm";

/**
 * WhatsApp updates from an order to the WhatsApp bot and back, on an empty database. The bot is a stand-in on this
 * computer that answers the way ours does (its own tests are in its own project); no message leaves this computer.
 */

const need = createRequire(path.join(process.cwd(), "package.json"));
const noVisitor = async () => { throw new Error("no visitor here"); };
for (const [name, exports] of Object.entries({
  "next/navigation": { redirect: () => { throw new Error("redirect"); } },
  "next/headers": { headers: noVisitor, cookies: noVisitor, draftMode: async () => ({ isEnabled: false }) },
  "next/cache": { cacheLife: () => {}, cacheTag: () => {} },
  "next/server": { after: (f: () => unknown) => f() },
})) need.cache[need.resolve(name)] = { exports, loaded: true } as NodeJS.Module;

const PORT = 55473, dir = mkdtempSync(path.join(tmpdir(), "pwm-wa-"));
process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PORT}/wa`;
process.env.SETTINGS_SECRET = randomBytes(48).toString("base64url");
const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port: PORT, persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });

/* ---------- the stand-in bot ---------- */

const KEY = randomBytes(32).toString("base64url");
type Sent = { id: string; phone: string; template: string; language: string; params: Record<string, string>; expires_at: string };
const got = new Map<string, Sent & { state: string; error: string | null }>();
let asked: string[] = [], calls = 0;
/** "lost": takes the message, but the shop never hears so */
let mood: "ok" | "down" | "lost" | "refuse" = "ok", first = "queued";
const bot = createServer((req, res) => {
  let raw = "";
  req.on("data", d => { raw += d; }).on("end", () => {
    const say = (code: number, x: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(x)); };
    calls++;
    if (mood === "down") return say(502, {});
    if (req.headers.authorization !== `Bearer ${KEY}`) return say(401, { detail: "That key is not right." });
    if (req.url === "/api/shop/ping") return say(200, { ok: true, audience: "test", wati: true });
    const b = JSON.parse(raw);
    if (req.url === "/api/shop/messages/status") {
      asked = b.ids;
      return say(200, { messages: b.ids.flatMap((id: string) => { const m = got.get(id); return m ? [{ id, state: m.state, error: m.error, updated_at: "" }] : []; }) });
    }
    if (mood === "refuse") return say(422, { detail: "No approved template called mini_order_confirmed in WATI." });
    const known = got.get(b.id);
    if (!known) got.set(b.id, { ...b, state: first, error: null });
    if (mood === "lost") return req.socket.destroy();
    say(known ? 200 : 202, { id: b.id, state: got.get(b.id)!.state, ...(known && { error: known.error }) });
  });
});

let wa: typeof import("../src/server/whatsapp"), db: ReturnType<typeof import("../src/server/db").getDb>, schema: typeof import("../src/server/db").schema, url = "", n = 0;

async function order(more: object = {}) {
  n++;
  const [c] = await db.insert(schema.customers).values({ name: "Asha Test", mobile: `90000000${10 + n}` }).returning();
  const [o] = await db.insert(schema.orders).values({ code: `PWM-80000${n}`, customerId: c.id, paymentStatus: "paid", items: [{ product: "p", finish: "f", size: "s", qty: 1000, description: "Stand-up pouch", perPiece: 12, subtotal: 100, gst: 0, shipping: 0, total: 100 }],
    itemCount: 1, pieces: 1000, subtotal: 100, gst: 0, shipping: 0, total: 684400, contactName: "Asha\n\nTest     Foods", mobile: c.mobile, address: "12 Test Road", city: "Mumbai", pincode: "400001", acks: [], phoneVerified: true, whatsappUpdates: true, ...more }).returning();
  return o;
}
const rows = (orderId: string) => db.select().from(schema.customerMessages).where(eq(schema.customerMessages.orderId, orderId)).orderBy(desc(schema.customerMessages.createdAt));
const last = async (orderId: string) => (await rows(orderId))[0];
const due = (id: string) => db.update(schema.customerMessages).set({ nextAt: new Date() }).where(eq(schema.customerMessages.id, id));
const age = (id: string, hours: number) => db.update(schema.customerMessages).set({ createdAt: sql`now() - make_interval(hours => ${hours})` }).where(eq(schema.customerMessages.id, id));

async function settings(more: object = {}) {
  const view = await wa.getWhatsAppView();
  const { secretReady: _, ...form } = view;
  const events = Object.fromEntries(Object.entries(form.events).map(([k, e]) => [k, { ...e, on: true }]));
  const typed = { ...form, events, enabled: true, botUrl: url, botKey: "", ...more };
  await wa.saveWhatsApp(wa.WhatsAppInput.parse(typed), view, null as unknown as string);
}

before(async () => {
  await new Promise<void>(done => bot.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(bot.address() as AddressInfo).port}`;
  await pg.initialise(); await pg.start(); await pg.createDatabase("wa");
  await (await import("../src/server/db/migrate")).migrateAndSeed();
  const d = await import("../src/server/db");
  ({ schema } = d); db = d.getDb();
  wa = await import("../src/server/whatsapp");
}, { timeout: 120_000 });

after(async () => {
  bot.close();
  await (await import("../src/server/db")).getPool().end();
  if (process.platform === "win32") execFileSync("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe", ["stop", "-D", dir, "-m", "fast", "-w"], { stdio: "ignore" });
  else await pg.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
beforeEach(async () => { mood = "ok"; first = "queued"; got.clear(); asked = []; await wa.checkBot().catch(() => {}); });

test("switched on only with an address and a key; the key is kept encrypted", async () => {
  await assert.rejects(settings({ botUrl: "" }), /bot address and the key/);
  await assert.rejects(settings({ botKey: "" }), /bot address and the key/);
  for (const bad of ["http://bot.example.com", "ftp://bot.example.com", "bot", "https://u:p@bot.example.com"]) assert.equal(wa.WhatsAppInput.safeParse({ ...(await wa.getWhatsAppView()), botUrl: bad }).success, false, bad);
  await settings({ botKey: KEY });
  const saved = JSON.stringify(await db.select().from(schema.settings).where(eq(schema.settings.key, "whatsapp")));
  assert.ok(!saved.includes(KEY) && !JSON.stringify(await wa.getWhatsAppView()).includes(KEY));
  assert.match(await wa.checkBot(), /test numbers only/);
});

test("an order's message reaches the bot with clean values, and its result comes back", async () => {
  const o = await order();
  assert.equal((await wa.notifyCustomer("orderConfirmed", o.id)).ok, true);
  const m = await last(o.id), b = got.get(m.id)!;
  assert.deepEqual([m.status, m.botBody, m.nextAt], ["queued", null, null]);
  assert.deepEqual([b.phone, b.template, b.language], [`91${o.mobile}`, "mini_order_confirmed", "en"]);
  assert.deepEqual(b.params, { 1: "Asha Test Foods", 2: o.code, 3: "Stand-up pouch", 4: "₹6,844" });
  for (const state of ["sent", "delivered", "read", "delivered"]) { b.state = state; await wa.readBotReports(); }
  assert.equal((await last(o.id)).status, "read"); // never backwards
  asked = []; await wa.readBotReports();
  assert.ok(!asked.includes(m.id)); // read is the end
});

test("the bot is down: it waits, and goes out once under the same id", async () => {
  const o = await order();
  mood = "down";
  assert.equal((await wa.notifyCustomer("orderConfirmed", o.id)).ok, true);
  let m = await last(o.id);
  assert.equal(m.status, "queued");
  assert.ok(m.nextAt && m.nextAt > new Date() && m.error);
  mood = "ok";
  await wa.sendWaiting();
  assert.equal(got.size, 0); // not due yet
  await due(m.id);
  await Promise.all([wa.sendWaiting(), wa.sendWaiting()]);
  m = await last(o.id);
  assert.deepEqual([got.size, got.has(m.id), m.error, m.nextAt, (await rows(o.id)).length], [1, true, null, null, 1]);
});

test("the answer got lost: handed over again, the bot has it once", async () => {
  const o = await order();
  mood = "lost";
  await wa.notifyCustomer("dispatched", o.id);
  const m = await last(o.id);
  got.get(m.id)!.state = "sent";
  mood = "ok";
  await due(m.id); await wa.sendWaiting();
  assert.deepEqual([got.size, (await last(o.id)).status], [1, "sent"]);
});

test("given up after the last try, and refused messages are not tried again", async () => {
  const o = await order();
  mood = "down";
  await wa.notifyCustomer("delivered", o.id);
  const { id } = await last(o.id);
  for (let i = 0; i < 5; i++) { assert.equal((await last(o.id)).status, "queued"); await due(id); await wa.sendWaiting(); }
  assert.deepEqual([(await last(o.id)).status, (await last(o.id)).botBody], ["failed", null]);
  mood = "refuse"; await wa.checkBot(); // it is back
  assert.equal((await wa.notifyCustomer("orderConfirmed", o.id)).ok, false);
  assert.match((await last(o.id)).error!, /No approved template/);
});

test("a wrong key is said in plain words", async () => {
  await settings({ botKey: "another-key-that-is-long-enough-0000" });
  const o = await order();
  await wa.notifyCustomer("delivered", o.id);
  assert.deepEqual([(await last(o.id)).status, (await last(o.id)).error], ["failed", "The bot did not accept the key."]);
  await assert.rejects(wa.checkBot(), /did not accept the key/);
  await settings({ botKey: KEY });
});

test("switched off while messages wait: they are never sent days later", async () => {
  const o = await order();
  mood = "down"; await wa.notifyCustomer("delivered", o.id); mood = "ok";
  const { id } = await last(o.id);
  await settings({ enabled: false });
  await due(id); await wa.sendWaiting();
  assert.deepEqual([got.size, (await last(o.id)).status], [0, "queued"]);
  await age(id, 48);
  await wa.sendWaiting();
  await settings({ enabled: true });
  await due(id); await wa.sendWaiting();
  assert.deepEqual([got.size, (await last(o.id)).status, (await last(o.id)).error], [0, "failed", "Too late to send."]);
});

test("no box ticked and demo orders: skipped; an admin's Send reaches a demo order", async () => {
  const no = await order({ whatsappUpdates: false }), demo = await order({ phoneVerified: false });
  await wa.notifyCustomer("orderConfirmed", no.id); await wa.notifyCustomer("orderConfirmed", demo.id);
  assert.deepEqual([(await last(no.id)).status, (await last(demo.id)).status, got.size], ["skipped", "skipped", 0]);
  first = "sent";
  const r = await wa.notifyCustomer("orderConfirmed", demo.id, {}, { force: true });
  assert.deepEqual([r.ok, got.size, (await last(demo.id)).status], [true, 1, "sent"]);
});

test("an admin's Send shows why it failed", async () => {
  const o = await order();
  setTimeout(() => { for (const m of got.values()) { m.state = "failed"; m.error = "Message undeliverable (131026)"; } }, 300);
  const r = await wa.notifyCustomer("delivered", o.id, {}, { force: true });
  assert.deepEqual([r.ok, (await last(o.id)).status], [false, "failed"]);
  assert.match((r as { error: string }).error, /undeliverable/);
});

test("“may have been sent” is corrected by a later report; no answer for a day is said", async () => {
  const o = await order();
  await wa.notifyCustomer("delivered", o.id);
  const { id } = await last(o.id), b = got.get(id)!;
  b.state = "failed"; b.error = "WATI gave no clear answer. The message may have been sent.";
  await wa.readBotReports();
  assert.equal((await last(o.id)).status, "failed");
  b.state = "delivered"; b.error = null;
  await wa.readBotReports();
  assert.deepEqual([(await last(o.id)).status, (await last(o.id)).error], ["delivered", null]);
  await wa.notifyCustomer("dispatched", o.id);
  const second = await last(o.id);
  got.clear(); await age(second.id, 30);
  await wa.readBotReports();
  assert.match((await db.select().from(schema.customerMessages).where(eq(schema.customerMessages.id, second.id)))[0].error!, /No result/);
});

test("the answer got lost and it failed meanwhile: the bot's reason is kept, and a sure answer replaces an unsure one", async () => {
  const o = await order();
  mood = "lost"; await wa.notifyCustomer("delivered", o.id); mood = "ok";
  const { id } = await last(o.id), b = got.get(id)!;
  b.state = "failed"; b.error = "WATI gave no clear answer. The message may have been sent.";
  await due(id); await wa.sendWaiting();
  assert.match((await last(o.id)).error!, /may have been sent/);
  b.error = "Message undeliverable (131026)";
  await wa.readBotReports();
  assert.equal((await last(o.id)).error, "Message undeliverable (131026)");
});

test("while the bot is away, a row of automatic messages waits for it once, not one by one", async () => {
  const all = [await order(), await order(), await order()];
  mood = "down"; calls = 0;
  for (const o of all) await wa.notifyCustomer("delivered", o.id);
  assert.equal(calls, 1);
  mood = "ok";
  for (const o of all) await due((await last(o.id)).id);
  await wa.sendWaiting();
  assert.equal(got.size, 3);
});

test("the saved key is not sent to another address, and the screen's list leaves the number for the bot out", async () => {
  await assert.rejects(settings({ botUrl: "https://elsewhere.example.com" }), /Enter the key again/);
  const o = await order();
  mood = "down"; await wa.notifyCustomer("delivered", o.id);
  assert.ok((await last(o.id)).botBody && !("botBody" in (await wa.listCustomerMessages({ orderId: o.id }))[0]));
});

test("a saved key that can no longer be read: the order shows it, nothing breaks", async () => {
  const [{ value }] = await db.select().from(schema.settings).where(eq(schema.settings.key, "whatsapp"));
  await db.execute(sql`update settings set value = jsonb_set(value, '{botKey}', '"v1:broken"') where key = 'whatsapp'`);
  await wa.getWhatsAppView();
  (globalThis as unknown as { __pwmWhatsApp?: unknown }).__pwmWhatsApp = undefined;
  const o = await order();
  assert.equal((await wa.notifyCustomer("delivered", o.id)).ok, false);
  assert.match((await last(o.id)).error!, /set up/);
  await db.update(schema.settings).set({ value }).where(eq(schema.settings.key, "whatsapp"));
  (globalThis as unknown as { __pwmWhatsApp?: unknown }).__pwmWhatsApp = undefined;
});

test("a message the bot never spoke of for a week is not left waiting", async () => {
  const o = await order();
  await wa.notifyCustomer("delivered", o.id);
  const { id } = await last(o.id);
  await db.execute(sql`update customer_messages set status = 'queued', next_at = null, created_at = now() - interval '8 days' where id = ${id}`);
  await wa.sendWaiting();
  assert.equal((await last(o.id)).status, "failed");
});

test("a test message works while updates are switched off, and is not tried later", async () => {
  await settings({ enabled: false });
  first = "sent";
  assert.match(await wa.sendTestUpdate("orderConfirmed", "9000000099"), /^Sent/);
  mood = "down";
  await assert.rejects(wa.sendTestUpdate("orderConfirmed", "9000000099"), /could not be reached/);
  const [m] = await db.select().from(schema.customerMessages).orderBy(desc(schema.customerMessages.createdAt)).limit(1);
  assert.deepEqual([m.status, m.nextAt], ["failed", null]);
  await settings({ enabled: true });
});

test("a template name saved before the bot gets its new name", async () => {
  await db.execute(sql`update settings set value = jsonb_set(value, '{events,delivered,template}', '"order_delivered"') where key = 'whatsapp'`);
  assert.equal((await wa.getWhatsAppView()).events.delivered.template, "mini_order_delivered");
});
