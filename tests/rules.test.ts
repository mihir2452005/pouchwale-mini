import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { artworkMime, isArtwork } from "../src/lib/artwork-types";
import { isValidGstin } from "../src/lib/gstin";
import { computeInvoice, type InvoiceDraft } from "../src/lib/invoice";
import { planAfterHold, planFrom, stepsDue } from "../src/lib/pipeline";
import { openToken, signToken } from "../src/server/secrets";

/** The rules that cost money or trust when they break. No server or database: runs in seconds. */

const bytes = (s: string) => new TextEncoder().encode(s);
const india = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+05:30`);

test("GST numbers: a mistyped one is refused", () => {
  assert.equal(isValidGstin("27AAPFU0939F1ZV"), true);
  assert.equal(isValidGstin("27AAPFU0939F1ZW"), false); // wrong check character
  assert.equal(isValidGstin("55AAPFU0939F1ZV"), false); // no such state
  assert.equal(isValidGstin(""), false);
});

test("artwork: only real PDF, CDR and AI files", () => {
  assert.equal(artworkMime("front.PDF"), "application/pdf");
  assert.equal(artworkMime("photo.jpg"), null);
  assert.equal(artworkMime("front.pdf.exe"), null);
  assert.equal(isArtwork(artworkMime("front.pdf"), bytes("%PDF-1.7\n")), true);
  assert.equal(isArtwork(artworkMime("front.pdf"), bytes("MZ this is a program")), false); // renamed file
  assert.equal(isArtwork(artworkMime("front.cdr"), bytes("RIFF1234CDRD")), true);
  assert.equal(isArtwork(artworkMime("front.cdr"), bytes("PK\x03\x04 some other zip")), false);
});

test("order steps: working days skip Sunday, and hold stops them", () => {
  // approved on Thursday 1 October 2026: 4 October is a Sunday
  const plan = planFrom(india("2026-10-01", 12), { productionDay: 1, qualityDay: 3, dispatchDays: 9 });
  assert.deepEqual(plan, {
    autoProductionAt: india("2026-10-02", 10), autoQualityAt: india("2026-10-05", 10), autoDispatchAt: india("2026-10-12", 18),
  });
  const order = { status: "artwork_approved", autoHeldAt: null, ...plan };
  assert.deepEqual(stepsDue(order, india("2026-10-02", 9)), []);
  assert.deepEqual(stepsDue(order, india("2026-10-02", 11)).map(s => s.status), ["in_production"]);
  const held = { ...order, autoHeldAt: india("2026-10-02", 9) };
  assert.deepEqual(stepsDue(held, india("2026-10-20", 9)), []);
  // after a hold every step still to come is in the future: Continue never dispatches on the spot
  const now = india("2026-10-20", 9);
  for (const at of Object.values(planAfterHold(held, now))) assert.ok(at > now);
});

test("invoices: tax is right, and the total is what the customer paid", () => {
  const party = { name: "Test", address: "1 Test Road", city: "Ahmedabad", pincode: "380001", state: "24" };
  const line = { kind: "pouch" as const, description: "Pouch", hsn: "3923", unit: "PCS", rate: 18, qty: 1000, baseQty: 1000, amount: 1_234_500 };
  const draft = (placeOfSupply: string): InvoiceDraft => ({ buyer: { ...party, gstin: "" }, ship: party, placeOfSupply, lines: [line] });
  const charged = 1_234_500 + 222_200; // GST rounded to whole rupees, as the shop does
  const same = computeInvoice(draft("24"), "24", charged).totals;
  assert.deepEqual([same.cgst, same.sgst, same.igst, same.total], [111_105, 111_105, 0, charged]);
  const other = computeInvoice(draft("27"), "24", charged).totals;
  assert.deepEqual([other.cgst, other.sgst, other.igst, other.total], [0, 0, 222_210, charged]);
});

test("sealed tokens: changed, expired or used for another purpose means refused", () => {
  process.env.SETTINGS_SECRET = "only-for-the-checks-".padEnd(48, "x");
  const token = signToken("artwork-pass", { c: "PWM-1" }, 60);
  assert.equal(openToken<{ c: string }>("artwork-pass", token)?.c, "PWM-1");
  assert.equal(openToken("customer-login", token), null);
  const parts = token.split(".");
  parts[2] = (parts[2][0] === "A" ? "B" : "A") + parts[2].slice(1);
  assert.equal(openToken("artwork-pass", parts.join(".")), null);
  assert.equal(openToken("artwork-pass", signToken("artwork-pass", { c: "PWM-1" }, -1)), null);
});

test("database updates: every file is listed, in order", () => {
  const { entries } = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string; when: number }[] };
  // an update dated before the one above it would be skipped without a word
  entries.forEach((e, i) => assert.ok(i === 0 || e.when > entries[i - 1].when, `${e.tag} is dated before the update above it`));
  for (const e of entries) assert.ok(existsSync(`drizzle/${e.tag}.sql`), `${e.tag}.sql is missing`);
  assert.deepEqual(readdirSync("drizzle").filter(f => f.endsWith(".sql")).sort(), entries.map(e => `${e.tag}.sql`).sort());
});
