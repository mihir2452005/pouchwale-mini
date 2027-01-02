import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, test } from "node:test";
import { parseEnv } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import ExcelJS from "exceljs";
import { Pool } from "pg";
import { sealRequest } from "../src/server/bridge";

/**
 * The whole system, as it runs on the internet: a new empty database, v1 on top of it, and the public shop in front.
 * Needs `npm run build` first. Everything here (keys, numbers, files) is made up and thrown away afterwards.
 */

const DB = 55471, V1 = `http://127.0.0.1:4311`, SHOP = `http://127.0.0.1:4312`;
const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB}/checks`;
/** Small on purpose: proves uploads stop at ARTWORK_DB_LIMIT_MB. An empty shop's database is about 10 MB. */
const LIMIT_MB = 36;
const MB = 1024 * 1024;
const secret = () => randomBytes(48).toString("base64url");
const BRIDGE_SECRET = process.env.BRIDGE_SECRET = secret();

const dir = mkdtempSync(path.join(tmpdir(), "pwm-checks-"));
/** where v1 writes an Excel file before sending it */
const files = mkdtempSync(path.join(tmpdir(), "pwm-checks-files-"));
const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port: DB, persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
const pool = new Pool({ connectionString: DATABASE_URL });
// the server going away at the end is not a failure
pool.on("error", () => {});
/** `next start` also reads a developer's own .env files. Set to nothing here, so the checks can never reach a real database or key. */
const blank = Object.fromEntries([".env", ".env.local", ".env.production", ".env.production.local"]
  .filter(f => existsSync(f)).flatMap(f => Object.keys(parseEnv(readFileSync(f, "utf8")))).map(k => [k, ""]));
const servers: ChildProcess[] = [];
let output = "";

function start(port: number, env: Record<string, string>) {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: { ...blank, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: "production", BRIDGE_SECRET, ...env } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const s of [child.stdout, child.stderr]) s.on("data", d => { output += `[${port}] ${d}`; });
  servers.push(child);
}

async function ready(base: string) {
  for (let i = 0; i < 120 && servers.every(s => s.exitCode === null); i++) {
    const res = await fetch(`${base}/api/v1/health`).catch(() => null);
    if (res?.ok) return res.json();
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`${base} did not start:\n${output.slice(-3000)}`);
}

before(async () => {
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("checks");
  start(4311, { TEMP: files, TMPDIR: files, DATABASE_URL, SETTINGS_SECRET: secret(), LIVE_SITE_URL: SHOP, OTP_DEMO: "true", ALLOW_DEMO_ORDERS: "true", ARTWORK_DB_LIMIT_MB: String(LIMIT_MB) });
  assert.equal((await ready(V1)).database, "up");
  start(4312, { LIVE_SOURCE_URL: V1 });
  assert.equal((await ready(SHOP)).mode, "live site");
}, { timeout: 150_000 });

after(async () => {
  await Promise.all(servers.map(s => new Promise<void>(done => { s.once("exit", () => done()); s.kill("SIGKILL"); })));
  await pool.end();
  // embedded-postgres kills Postgres on Windows, which can leave a part of it running: ask it to stop properly there
  if (process.platform === "win32") execFileSync("node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe", ["stop", "-D", dir, "-m", "fast", "-w"], { stdio: "ignore" });
  else await pg.stop();
  for (const d of [dir, files]) rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows holds the files a moment longer
});

// what the servers said, when something failed
let shown = 0;
afterEach(t => {
  if ("error" in t && t.error) console.log(output.slice(shown).slice(-6000));
  shown = output.length;
});

/** the browser the shop actions come from, for the customer journey */
let visitorId: string | null = null;
/** A shop action, sent to v1 exactly as the public shop sends it. */
async function shop<T>(action: string, ...args: unknown[]) {
  const visitor = { ip: "203.0.113.7", userAgent: "checks", customer: null, visitorId };
  const msg = sealRequest("POST", "/api/v1/bridge", { visitor, call: { action, args } });
  const send = () => fetch(`${V1}/api/v1/bridge`, { method: "POST", headers: msg.headers, body: new Uint8Array(msg.body) });
  const res = await send();
  assert.equal(res.status, 200, `${action} was refused`);
  const reply = msg.openReply<{ result: T }>(Buffer.from(await res.arrayBuffer()));
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return { result: reply.body.result, again: send };
}

type Placed = { ok: boolean; id: string; total: number; artworkPass: string; error?: string };
type Started = { ok: boolean; error?: string; files: { id: string; parts: number }[]; partBytes: number };

async function order(mobile: string, more: object = {}) {
  const { result: sent } = await shop<{ ticket: string }>("requestOtp", mobile, null);
  const { result: checked } = await shop<{ proof: string }>("verifyOtp", sent.ticket, "123456");
  return shop<Placed>("placeOrder", {
    items: [{ product: "standup-zipper", finish: "matte", size: "s", qty: 500, variants: 1 }], mobile, name: "Test Customer",
    address: "1 Test Road, Test Area", city: "Ahmedabad", pincode: "380001", acks: { colour: true, qty: true, extras: true, cancel: true },
    otpProof: checked.proof, ...more,
  });
}
const pdf = (size: number) => { const b = randomBytes(size); b.write("%PDF-1.7\n"); return b; };

test("public pages open, private ones stay closed", async () => {
  const home = await fetch(SHOP);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /pouch/i);
  assert.equal((await fetch(`${V1}/admin/login`)).status, 200);
  for (const p of ["orders", "customers", "leads", "analytics/summary", "admin/export/orders", `admin/artwork/${crypto.randomUUID()}`]) {
    const res = await fetch(`${V1}/api/v1/${p}`);
    assert.equal(res.status, 401, `/api/v1/${p} answered ${res.status} without a login`);
  }
});

test("search engines: the policies have their own pages, and private pages say noindex", async () => {
  const sitemap = await (await fetch(`${SHOP}/sitemap.xml`)).text();
  const titles = new Set<string>();
  for (const page of ["", "privacy", "cookies", "terms"]) {
    const res = await fetch(`${SHOP}/${page}`, { redirect: "manual" });
    assert.equal(res.status, 200, `/${page}`);
    // a browser that keeps an old copy crashes after an update (next.config.ts)
    assert.match(res.headers.get("cache-control") ?? "", /no-cache/, `/${page} may be kept by browsers`);
    const html = await res.text(), title = html.match(/<title>([^<]*)/)?.[1] ?? "";
    assert.match(html, new RegExp(`<link rel="canonical" href="[^"]*[^/]${page && `/${page}`}"`), `/${page} canonical`);
    assert.equal(html.match(/<h1/g)?.length, 1, `/${page} has one h1`);
    assert.ok(title.length > 5 && title.length <= 65, `/${page} title: ${title}`);
    titles.add(title);
    assert.match(sitemap, new RegExp(`<loc>[^<]*/${page}</loc>`));
    if (page) assert.match(await (await fetch(`${SHOP}/`)).text(), new RegExp(`href="/${page}"`), `the shop links to /${page}`);
  }
  assert.equal(titles.size, 4);
  assert.match(await (await fetch(`${SHOP}/terms`)).text(), /cancel/i); // the words are in the page, not fetched later
  assert.match(await (await fetch(`${SHOP}/account`)).text(), /name="robots" content="noindex/);
  assert.equal((await fetch(`${SHOP}/no-such-page`)).status, 404);
});

test("an order is saved with the server's own price", async () => {
  const { data } = await (await fetch(`${V1}/api/v1/catalog`)).json();
  const price = data.prices.find((p: Record<string, unknown>) => p.product === "standup-zipper" && p.finish === "matte" && p.size === "s" && p.qty === 500);
  const subtotal = price.perPiecePaise * 500;
  const total = subtotal + Math.round((subtotal * data.gstRate) / 100) * 100 + data.shippingPaise;
  // a price changed in the browser is refused
  assert.equal((await order("9876500001", { shownTotal: 1 })).result.ok, false);
  const { result, again } = await order("9876500001", { shownTotal: total });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.total, total);
  assert.equal(result.id, "ORD-0001"); // the refused one took no number
  const { rows } = await pool.query("select total, status from orders where code = $1", [result.id]);
  assert.deepEqual(rows, [{ total, status: "placed" }]);
  // the same sealed message can't be used twice, so nobody can repeat an order by copying it
  assert.equal((await again()).status, 404);
});

test("machines overbooked: 500 pouches can still be ordered in many variants, a bigger quantity can't", async () => {
  await pool.query("insert into settings (key, value) values ('machine-capacity', '{\"perDay\": 1}')");
  try {
    const item = (qty: number, variants: number) => ({ items: [{ product: "standup-zipper", size: "s", finish: "matte", qty, variants }] });
    const { result } = await order("9876500003", item(500, 7));
    assert.equal(result.ok, true, result.error);
    const { rows } = await pool.query("select pieces from orders where code = $1", [result.id]);
    assert.deepEqual(rows, [{ pieces: 3500 }]);
    const { result: bigger } = await order("9876500004", item(1000, 1));
    assert.equal(bigger.ok, false);
    assert.match(bigger.error ?? "", /fully booked/);
  } finally {
    await pool.query("delete from settings where key = 'machine-capacity'");
  }
});

test("artwork goes into the database and comes back unchanged", async () => {
  const { rows: [{ last }] } = await pool.query("select max(code) as last from orders");
  const { result: placed } = await order("9876500002");
  assert.equal(placed.ok, true, placed.error);
  assert.equal(Number(placed.id.slice(4)), Number(last.slice(4)) + 1); // the next number of the series
  // a number from before the ORD series still finds the order
  await pool.query("update orders set old_code = 'PWM-482913' where code = $1", [placed.id]);
  const track = async (code: string) => (await shop<{ code: string } | null>("trackOrder", { code, mobile: "9876500002" })).result?.code;
  assert.deepEqual([await track("PWM-482913"), await track(placed.id), await track("PWM-482914")], [placed.id, placed.id, undefined]);
  const file = pdf(9 * MB + 123); // three pieces, the last one short
  const announce = (code: string, pass: string, size: number) =>
    shop<Started>("startArtworkUpload", { code, pass, slot: 1, files: [{ name: "front.pdf", size, mime: "application/pdf" }] });
  const { result: up } = await announce(placed.id, placed.artworkPass, file.length);
  assert.equal(up.ok, true, up.error);
  assert.equal(up.files[0].parts, 3);
  // through the public shop, as the customer's browser does it
  const send = (part: number, body: Buffer, pass = placed.artworkPass) => fetch(`${SHOP}/api/v1/artwork/${up.files[0].id}/${part}`, {
    method: "PUT", body: new Uint8Array(body), headers: { origin: SHOP, "x-order": placed.id, "x-artwork-pass": pass, "content-type": "application/octet-stream" },
  });
  const piece = (n: number) => file.subarray(n * up.partBytes, (n + 1) * up.partBytes);
  assert.equal((await send(0, piece(0), "someone-else")).status, 403);
  assert.equal((await send(0, Buffer.alloc(up.partBytes, "x"))).status, 415); // not a PDF inside
  const finish = () => shop<{ ok: boolean; error?: string }>("finishArtworkUpload", { code: placed.id, pass: placed.artworkPass, fileIds: [up.files[0].id] });
  for (const n of [0, 1]) assert.equal((await send(n, piece(n))).status, 200);
  assert.equal((await finish()).result.ok, false); // a piece is still missing
  assert.equal((await send(2, piece(2))).status, 200);
  assert.equal((await finish()).result.ok, true);
  assert.equal((await pool.query("select status from orders where code = $1", [placed.id])).rows[0].status, "artwork_pending");

  // the team downloads it
  const token = secret();
  const { rows: [admin] } = await pool.query("insert into admin_users (email, name, password_hash, is_superadmin) values ('checks@example.com', 'Checks', 'none', true) returning id");
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '1 hour')", [createHash("sha256").update(token).digest("hex"), admin.id]);
  const down = await fetch(`${V1}/api/v1/admin/artwork/${up.files[0].id}`, { headers: { cookie: `pwm_admin=${token}` } });
  assert.equal(down.status, 200);
  assert.ok(Buffer.from(await down.arrayBuffer()).equals(file), "the file came back different");

  // and uploads stop before the database is full (ARTWORK_DB_LIMIT_MB)
  const { result: next } = await order("9876500003");
  assert.equal((await announce(next.id, next.artworkPass, 24 * MB)).result.ok, false);
  assert.match(output, /the database is nearly full/);
  assert.equal((await announce(next.id, next.artworkPass, 1 * MB)).result.ok, true);
});

test("only Dispatch gets the customer's phone number and address, also in the page's source", async () => {
  const mobile = "9876500004", street = "42 Hidden Lane, Test Area";
  const { result: placed } = await order(mobile, { address: street });
  assert.equal(placed.ok, true, placed.error);
  const { rows: [{ id }] } = await pool.query("select id from orders where code = $1", [placed.id]);
  const { rows: [{ id: jobId }] } = await pool.query("insert into production_jobs (order_id, slot, art, approved_at, po_year, po_seq, po_date, proof) values ($1, 1, 'approved', now(), '26-27', 1, now(), 1) returning id", [id]);
  for (const stage of ["printing", "lamination", "slitting", "pouching", "dispatch"]) {
    await pool.query("update production_jobs set stage = $1, stage_at = now() where order_id = $2", [stage, id]);
    const token = secret(), email = `${stage}@example.com`;
    await pool.query("insert into admin_users (email, name, password_hash, role_id) select $1, $1, 'none', id from roles where permissions = $2", [email, [`production.${stage}`]]);
    await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) select $1, id, now() + interval '1 hour' from admin_users where email = $2", [createHash("sha256").update(token).digest("hex"), email]);
    const pdf = await fetch(`${V1}/api/v1/admin/job-bag/${jobId}`, { headers: { cookie: `pwm_admin=${token}` } });
    assert.equal(pdf.headers.get("content-type"), "application/pdf", `${stage} cannot print the production order`);
    assert.ok(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).equals(Buffer.from("%PDF-")));
    const page = await (await fetch(`${V1}/admin/production/${stage}`, { headers: { cookie: `pwm_admin=${token}` } })).text();
    assert.ok(page.includes(placed.id), `${stage} does not see the job`);
    for (const [what, text] of [["phone number", mobile], ["address", "Hidden Lane"]]) {
      assert.equal(page.includes(text), stage === "dispatch", `${stage}: the customer's ${what}`);
    }
  }
});

test("odd search text, dates and page numbers in an address never break a list", async () => {
  const token = secret();
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) select $1, id, now() + interval '1 hour' from admin_users where email = 'checks@example.com'", [createHash("sha256").update(token).digest("hex")]);
  const get = (path: string) => fetch(`${V1}${path}`, { headers: { cookie: `pwm_admin=${token}` } });
  const odd = ["q=%00", "q=a%00b", "status=%00", "from=2026-13-45", "to=2026-99-99", "offset=1e999", "offset=1.5", "offset=99999999999999999999", "limit=1.5", "limit=1e999", "q=%25_%5C'%22;--"];
  const lists = ["orders", "customers", "leads"].map(l => `/api/v1/${l}`);
  const pages = ["orders", "customers", "enquiries", "payments", "artwork", "invoices", "purchase-orders", "production/printing", "audit"].map(p => `/admin/${p}`);
  const wrong: string[] = [];
  for (const list of lists) for (const o of odd) {
    const res = await get(`${list}?${o}`);
    if (res.status !== 200) wrong.push(`${list}?${o}: ${res.status}`);
  }
  for (const kind of ["orders", "customers", "leads", "payments"]) {
    const res = await get(`/api/v1/admin/export/${kind}.xlsx?q=a%00b&from=2026-13-45`);
    if (res.status !== 200) wrong.push(`${kind}.xlsx: ${res.status}`);
  }
  // a page answers before its list is read, so what went wrong shows in what the server wrote
  for (const page of pages) for (const o of ["q=a%00b&from=2026-13-45", "offset=1e999", "offset=1.5"]) {
    const before = output.length;
    const res = await get(`${page}?${o}`);
    await res.text();
    if (res.status !== 200 || /error/i.test(output.slice(before))) wrong.push(`${page}?${o}: ${res.status}`);
  }
  assert.deepEqual(wrong, []);
  // the text around the odd character is still searched for
  const { rows: [{ code }] } = await pool.query("select code from orders limit 1");
  const found = await (await get(`/api/v1/orders?q=%00${code}`)).json();
  assert.deepEqual(found.data.map((o: { code: string }) => o.code), [code]);
});

test("the Excel files open, with the same rows as the lists, and nothing of them stays on the server", async () => {
  const token = secret();
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) select $1, id, now() + interval '1 hour' from admin_users where email = 'checks@example.com'", [createHash("sha256").update(token).digest("hex")]);
  const open = async (name: string) => {
    const res = await fetch(`${V1}/api/v1/admin/export/${name}`, { headers: { cookie: `pwm_admin=${token}` } });
    assert.equal(res.status, 200, name);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    return wb;
  };
  const { rows: orders } = await pool.query("select code, contact_name, total, items from orders order by placed_at desc, id desc");
  assert.ok(orders.length > 0);
  const wb = await open("orders.xlsx");
  assert.deepEqual(wb.worksheets.map(w => w.name), ["Orders", "Order lines"]);
  const [ws, lines] = wb.worksheets, at = (h: string) => (ws.getRow(1).values as string[]).indexOf(h);
  assert.equal(ws.getRow(1).font?.bold, true);
  assert.deepEqual(orders.map((_, i) => [at("Order"), at("Customer"), at("Total")].map(c => ws.getRow(i + 2).getCell(c).value)), orders.map(o => [o.code, o.contact_name, o.total / 100]));
  assert.equal(ws.rowCount, orders.length + 1);
  assert.equal(lines.rowCount, orders.reduce((n, o) => n + o.items.length, 1));
  assert.equal((await open(`orders.xlsx?q=${orders[0].code}`)).worksheets[0].rowCount, 2);
  const { rows: [{ n }] } = await pool.query("select count(*)::int n from customers");
  assert.equal((await open("customers.xlsx")).worksheets[0].rowCount, n + 1);
  // three payments: kept, sent back in part, sent back in full
  const paid = orders.slice(0, 3).map((o, i) => ({ ...o, rzp: `order_Refund${i}`, back: [0, 100, o.total][i], word: ["Paid", "Part refunded", "Refunded"][i] }));
  assert.equal(paid.length, 3);
  for (const p of paid) await pool.query("update orders set payment_status = 'paid', paid_at = now(), razorpay_order_id = $2, refunded = $3 where code = $1", [p.code, p.rzp, p.back]);
  const pay = (await open("payments.xlsx")).worksheets[0], col = (h: string) => (pay.getRow(1).values as string[]).indexOf(h);
  const words = new Map<unknown, unknown>();
  pay.eachRow(r => words.set(r.getCell(col("Razorpay order ID")).value, r.getCell(col("Payment")).value));
  for (const p of paid) assert.equal(words.get(p.rzp), p.word);
  assert.equal(pay.lastRow!.getCell(col("Amount")).value, paid.reduce((n, p) => n + p.total - p.back, 0) / 100);
  const list = async (status: string) => (await fetch(`${V1}/admin/payments?status=${status}`, { headers: { cookie: `pwm_admin=${token}` } })).text();
  const back = await list("refunded");
  assert.deepEqual(paid.map(p => back.includes(p.rzp)), [false, true, true]);
  assert.match(back, />part refunded</);
  assert.ok((await list("paid")).includes(paid[2].rzp));
  // the orders and the sample kits say the same, on their pages and in their Excel files
  const html = async (path: string) => (await (await fetch(`${V1}/admin/${path}`, { headers: { cookie: `pwm_admin=${token}` } })).text()).replaceAll("<!-- -->", "");
  const cells = async (name: string, head: string) => { const ws = (await open(name)).worksheets[0]; return ws.getRow(2).getCell((ws.getRow(1).values as string[]).indexOf(head)).value; };
  for (const p of paid) {
    assert.match(await html(`orders?q=${p.code}`), new RegExp(`font-bold">${p.word.toLowerCase()}</td>`));
    assert.match(await html(`orders/${p.code}`), new RegExp(`>${p.word === "Paid" ? "Paid \\(verified with Razorpay\\)" : p.word}</dd>`));
    assert.equal(await cells(`orders.xlsx?q=${p.code}`, "Payment"), p.word.toLowerCase());
  }
  for (const [i, [refunded, word]] of ([[0, "Paid"], [100, "Part refunded"], [19900, "Refunded"]] as const).entries()) {
    await pool.query("insert into leads (ref, kind, name, phone, topic, payment_status, amount, refunded) values ($1, 'sampleKit', 'Kit', $2, 'Sample kit', 'paid', 19900, $3)", [`PWM-KIT-9000${i}`, `987650090${i}`, refunded]);
    assert.match(await html(`enquiries?q=PWM-KIT-9000${i}`), new RegExp(`Shipping ₹199: ${word}<`));
    assert.equal(await cells(`leads.xlsx?q=PWM-KIT-9000${i}`, "Shipping payment"), word);
  }
  assert.deepEqual([pay.lastRow!.getCell(1).value, pay.lastRow!.font?.bold], ["Total received, less refunds", true]);
  for (let i = 0; i < 20 && readdirSync(files).some(f => f.startsWith("pwm-export-")); i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(readdirSync(files).filter(f => f.startsWith("pwm-export-")), []);
});

test("Customer updates: the bot's fields are there, the old WhatsApp address is gone", async () => {
  const token = randomBytes(32).toString("base64url");
  const { rows: [admin] } = await pool.query("insert into admin_users (email, name, password_hash, is_superadmin) values ('updates@example.com', 'Updates', 'none', true) returning id");
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '1 hour')", [createHash("sha256").update(token).digest("hex"), admin.id]);
  const page = await fetch(`${V1}/admin/updates`, { headers: { cookie: `pwm_admin=${token}` } }), html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /Bot address/); assert.match(html, /Check connection/); assert.match(html, /mini_order_confirmed/);
  assert.ok(!/Phone number ID|Verify token|Access token/.test(html));
  assert.equal((await fetch(`${V1}/api/v1/whatsapp/webhook`)).status, 404);
});

test("the customer journey: from the live shop to Admin, only while it is switched on", async () => {
  const until = async (what: string, ok: () => Promise<boolean>) => {
    for (let i = 0; i < 60; i++) { if (await ok()) return; await new Promise(r => setTimeout(r, 500)); }
    assert.fail(what);
  };
  const rows = async (id: string) => (await pool.query("select step, mobile, ms, visit_at from journey_steps where visitor_id = $1 order by first_at, id", [id])).rows;
  const send = async (visits: object[]) => {
    const msg = sealRequest("POST", "/api/v1/visits", { visits });
    assert.equal((await fetch(`${V1}/api/v1/visits`, { method: "POST", headers: msg.headers, body: new Uint8Array(msg.body) })).status, 200);
  };
  const step = (id: string, name: string, ms: number, at: number) => ({ type: "step", visitorId: id, step: name, ms, device: "mobile", at });
  const now = Date.now(), one = "visitor-journey-one", two = "visitor-journey-two";

  // switched off, as it is at first: nothing is kept and nobody is linked
  visitorId = one;
  await send([step(one, "site", 5_000, now)]);
  assert.equal((await order("9876500071")).result.ok, true);
  assert.equal((await rows(one)).length, 0);
  assert.equal((await pool.query("select 1 from visitor_links")).rowCount, 0);

  await pool.query("insert into settings (key, value) values ('journey', '{\"on\":true,\"days\":7}')");
  // a real browser on the live shop; before it has its number it is told to try again
  const browser = { "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", "sec-fetch-site": "same-origin", "content-type": "application/json" };
  const report = (headers: object, steps: object[]) => fetch(`${SHOP}/api/v1/journey`, { method: "POST", headers: { ...browser, ...headers }, body: JSON.stringify({ steps }) });
  assert.equal((await report({}, [{ step: "site", ms: 1000 }])).status, 409);
  const hello = await fetch(`${SHOP}/api/v1/visit`, { method: "POST", headers: browser, body: JSON.stringify({ path: "/" }) });
  const cookie = hello.headers.get("set-cookie")?.split(";")[0] ?? "", id = cookie.split("=")[1];
  assert.match(cookie, /^pwm_vid=/);
  assert.equal((await report({ cookie }, [{ step: "site", ms: 20_000 }, { step: "design", ms: 30_000 }])).status, 204);
  await report({ cookie, "sec-fetch-site": "cross-site", origin: "https://example.com" }, [{ step: "pay", ms: 1000 }]);
  await report({ cookie }, [{ step: "order", ms: 0 }]); // a browser cannot say that it ordered
  await until("the steps did not reach v1", async () => (await rows(id)).length === 2);
  assert.deepEqual((await rows(id)).map(r => [r.step, r.ms, r.mobile]), [["site", 20_000, null], ["design", 30_000, null]]);

  // inside the designer: each report holds the whole look, so the newest one counts; one that makes no sense is dropped
  const look = { look: "look-abcdef12", added: false, path: [1, 2], ms: [4000, 6000, 0, 0, 0], pauses: [], problems: [], choice: { product: "standup", size: "m", finish: "matte", qty: 1000, variants: 1, total: 123_00 } };
  const say = (design: object[]) => fetch(`${SHOP}/api/v1/journey`, { method: "POST", headers: { ...browser, cookie }, body: JSON.stringify({ steps: [], design }) });
  const looksOf = async (v: string) => (await pool.query("select look, screen, added, mobile, data from design_looks where visitor_id = $1 order by id", [v])).rows;
  assert.equal((await say([look])).status, 204);
  await until("the designer's report did not reach v1", async () => (await looksOf(id)).length === 1);
  await say([{ ...look, path: [9] }]); await say([{ ...look, look: "look-other-12", choice: { ...look.choice, qty: -5 } }]);
  await say([{ ...look, path: [1, 2, 3, 4], ms: [4000, 6000, 3000, 9000, 0], pauses: [{ screen: 4, ms: 65_000, back: false }] }]);
  await until("the newer report did not count", async () => (await looksOf(id))[0].screen === 4);
  assert.deepEqual((await looksOf(id)).map(r => [r.look, r.added, r.data.ms[3], r.data.pauses.length]), [["look-abcdef12", false, 9000, 1]]);

  // the buttons pressed: kept once, also when told twice, and only those of our own list
  const pressesOf = async (v: string) => (await pool.query("select press, mobile, device from presses where visitor_id = $1 order by at", [v])).rows;
  const press = (list: object[]) => fetch(`${SHOP}/api/v1/journey`, { method: "POST", headers: { ...browser, cookie }, body: JSON.stringify({ steps: [{ step: "kit", ms: 12_000 }], presses: list }) });
  assert.equal((await press([{ press: "kit-start", ago: 9000 }, { press: "kit-otp", ago: 2000 }])).status, 204);
  await press([{ press: "made-up", ago: 0 }]);
  await until("the presses did not reach v1", async () => (await pressesOf(id)).length === 2);
  assert.deepEqual(await pressesOf(id), [{ press: "kit-start", mobile: null, device: "mobile" }, { press: "kit-otp", mobile: null, device: "mobile" }]);
  const checkout = { type: "press", visitorId: two, press: "cart-checkout", device: "mobile", at: now - 2 * 3600_000 + 21_000 };
  await send([checkout]); await send([checkout]);
  assert.equal((await pressesOf(two)).length, 1);

  // a batch sent twice adds nothing, two tabs don't count double, and half an hour later is a new visit
  const at = now - 2 * 3600_000;
  const batch = [step(two, "site", 10_000, at), step(two, "cart", 20_000, at + 20_000)];
  await send(batch); await send(batch);
  assert.deepEqual((await rows(two)).map(r => [r.step, r.ms]), [["site", 10_000], ["cart", 20_000]]);
  await send([step(two, "cart", 20_000, at + 21_000)]);
  assert.ok((await rows(two))[1].ms <= 23_000, "the same seconds were counted twice");
  await send([step(two, "mobile", 1_000, at + 3600_000)]);
  assert.equal(new Set((await rows(two)).map(r => String(r.visit_at))).size, 2);

  // the order gives the steps before it a name, and is itself a step
  visitorId = two;
  const { result: placed } = await order("9876500072");
  assert.equal(placed.ok, true, placed.error);
  await until("the browser was not linked", async () => (await rows(two)).every(r => r.mobile === "9876500072") && (await rows(two)).some(r => r.step === "order"));
  assert.equal((await pressesOf(two))[0].mobile, "9876500072");
  // somebody else orders on the same browser: the first customer's steps stay theirs
  assert.equal((await order("9876500073")).result.ok, true);
  await until("the second customer was not linked", async () => (await pool.query("select mobile from visitor_links where visitor_id = $1", [two])).rows[0]?.mobile === "9876500073");
  assert.ok((await rows(two)).filter(r => ["site", "cart"].includes(r.step)).every(r => r.mobile === "9876500072"));
  await send([step(two, "cart", 4_000, Date.now())]);
  assert.ok((await rows(two)).some(r => r.step === "cart" && r.mobile === "9876500073"), "the second customer has no visit of their own");
  visitorId = null;

  // somebody who stopped at the address, in Admin
  await pool.query("insert into customers (mobile, name, source) values ('9876500074', 'Stopped Early', 'sign_in')");
  await pool.query("insert into visitor_links (visitor_id, mobile) values ('visitor-journey-three', '9876500074')");
  await send([step("visitor-journey-three", "site", 30_000, now - 9_000), step("visitor-journey-three", "address", 60_000, now)]);
  // somebody who stopped in the designer, and gave a number for a sample kit
  await pool.query("insert into customers (mobile, name, source) values ('9876500075', 'Designed Only', 'sample_kit')");
  const four = "visitor-journey-four", lookOf = { ...look, type: "look", visitorId: four, device: "mobile", path: [1, 2, 3, 4], at: now - 20 * 60_000 };
  await send([step(four, "design", 20_000, now - 20 * 60_000), lookOf]);
  await send([lookOf, { ...lookOf, path: [1], at: now - 40 * 60_000 }]); // told again, and one that arrives too late
  assert.deepEqual((await looksOf(four)).map(r => [r.screen, r.mobile]), [[4, null]]);
  await pool.query("insert into visitor_links (visitor_id, mobile) values ($1, '9876500075')", [four]);
  await pool.query("update journey_steps set mobile = '9876500075' where visitor_id = $1", [four]);
  await send([lookOf]);
  assert.equal((await looksOf(four))[0].mobile, "9876500075");
  const token = secret();
  const { rows: [admin] } = await pool.query("insert into admin_users (email, name, password_hash, is_superadmin) values ('journey@example.com', 'Journey', 'none', true) returning id");
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '1 hour')", [createHash("sha256").update(token).digest("hex"), admin.id]);
  const open = async (p: string) => { const r = await fetch(`${V1}${p}`, { headers: { cookie: `pwm_admin=${token}` } }); assert.equal(r.status, 200, p); return r.text(); };
  const stopped = await open("/admin/customers?step=address&seen=now");
  assert.match(stopped, /Stopped Early/); assert.ok(!stopped.includes("9876500072"));
  assert.ok(!(await open("/admin/customers?step=order")).includes("Stopped Early"));
  assert.ok(!(await open("/admin/customers?seen=inactive")).includes("Stopped Early"));
  const person = async (mobile: string) => open(`/admin/customers/${(await pool.query("select id from customers where mobile = $1", [mobile])).rows[0].id}`);
  assert.match(await person("9876500074"), /Now at/);
  const ordered = await person("9876500072");
  assert.match(ordered, /Placed an order/); assert.match(ordered, /After the order/);
  assert.match(await person("9876500071"), /No visit recorded/);
  // where customers stop: the step, the customers behind it, and everybody worth a call
  await pool.query("update journey_steps set last_at = last_at - interval '10 minutes', first_at = first_at - interval '10 minutes' where mobile = '9876500074'");
  const kpis = await open("/admin/where-stop?days=7");
  assert.match(kpis, /Slide 2: Sample kit/); assert.match(kpis, /To call back/);
  const atAddress = await open("/admin/where-stop?days=7&box=address&list=box");
  assert.match(atAddress, /Stopped Early/); assert.ok(!atAddress.includes("9876500072"));
  assert.match(await open("/admin/where-stop?days=7&list=call"), /9876500074/);
  const kitBox = await open("/admin/where-stop?days=7&box=kit&device=phone");
  assert.match(kitBox, /How long they stayed/); assert.match(kitBox, /Send OTP/);
  for (const q of ["box=site&device=laptop", "box=kit&list=box", "box=kit&list=box&device=phone", "box=design", "box=design-5", "box=pay&from=2027-01-01", "box=none&list=none&device=tv"]) await open(`/admin/where-stop?${q}`);
  assert.match(await open("/admin/where-stop?days=7&box=design-4&list=box"), /Designed Only/);
  assert.ok(!(await open("/admin/where-stop?days=7&box=design-2&list=box")).includes("Designed Only"));
  assert.match(await open("/admin/where-stop?days=7&box=design&list=box"), /Designing the pouch: Quantity|Designing the pouch<!-- -->: Quantity/);
  const designer = await person("9876500075");
  assert.match(designer, /Left at Quantity/); assert.match(designer, /₹123 on screen/);
  await open("/admin/where-stop?from=2027-13-45&to=x&at=nothing");
  const excel = new ExcelJS.Workbook();
  await excel.xlsx.load(await (await fetch(`${V1}/api/v1/admin/export/customers?step=address`, { headers: { cookie: `pwm_admin=${token}` } })).arrayBuffer());
  const sheet = excel.worksheets[0], titles = (sheet.getRow(1).values as string[]);
  assert.equal(sheet.rowCount, 2);
  assert.equal(sheet.getRow(2).getCell(titles.indexOf("Stopped at")).value, "Delivery address");
});

test("the invoice setup page opens, with the government login in it", async () => {
  const token = randomBytes(32).toString("base64url");
  const { rows: [admin] } = await pool.query("insert into admin_users (email, name, password_hash, is_superadmin) values ('invoices@example.com', 'Invoices', 'none', true) returning id");
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '1 hour')", [createHash("sha256").update(token).digest("hex"), admin.id]);
  const page = await fetch(`${V1}/admin/invoice-setup`, { headers: { cookie: `pwm_admin=${token}` } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Government e-invoice portal/);
});

test("an invoice PDF can be uploaded only from the admin panel, by someone who may approve invoices", async () => {
  const { rows: [{ id: admin }] } = await pool.query("select id from admin_users where email = 'invoices@example.com'"), token = secret();
  await pool.query("insert into admin_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '1 hour')", [createHash("sha256").update(token).digest("hex"), admin]);
  const { rows: [{ id }] } = await pool.query("insert into invoices (order_id, draft) select id, '{\"buyer\":{\"gstin\":\"27AAPFU0939F1ZV\"},\"ship\":{},\"lines\":[]}' from orders limit 1 returning id");
  const upload = async (headers: Record<string, string>, size = 2 * MB) => {
    const res = await fetch(`${V1}/api/v1/admin/invoices/${id}`, { method: "POST", body: new Uint8Array(pdf(size)), headers: { "content-type": "application/pdf", "x-details": encodeURIComponent(JSON.stringify({ do: "approve", version: 1, number: "SAP/1", date: "2026-12-31" })), ...headers } });
    return [res.status, JSON.stringify(await res.json())] as const;
  };
  const cookie = `pwm_admin=${token}`, here = { "sec-fetch-site": "same-origin" };
  assert.equal((await upload({ cookie, "sec-fetch-site": "cross-site" }))[0], 403);
  assert.match((await upload(here))[1], /"ok":false/);
  assert.match((await upload({ ...here, cookie }, 4 * MB))[1], /up to 3 MB/);
  // 2 MB arrives whole and is looked at: this made-up draft does not fit its order
  assert.match((await upload({ ...here, cookie }))[1], /order changed after this draft/);
  const { rows: [row] } = await pool.query("select status, number from invoices where id = $1", [id]);
  assert.deepEqual(row, { status: "draft", number: null });
});
