import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { artworkMime, isArtwork } from "../src/lib/artwork-types";
import { isValidGstin } from "../src/lib/gstin";
import { computeInvoice, fitsFormat, type InvoiceDraft } from "../src/lib/invoice";
import { flat, mergeFields, unflat } from "../src/lib/merge";
import { knownBoxes, sheetValues, type SheetText } from "../src/lib/po-sheet";
import { DEFAULT_SETUP, fillLayers } from "../src/lib/production";
import { isWorkingDay, moveDay, planAfterHold, planFrom, stepsDue, workingDayNumber, workingDaysBetween } from "../src/lib/pipeline";
import { addWorkingDays, dispatchPromise, indiaDate } from "../src/lib/catalog";
import { WHATSAPP_TEMPLATES, forMeta } from "../src/lib/whatsapp-templates";
import { weekdaysText } from "../src/lib/holidays";
import { doneToday, workOf } from "../src/lib/my-day";
import { parcelProblem } from "../src/lib/kit";
import { ORDER_CODE, DEFAULT_CODES, codeProblem, makeCode } from "../src/lib/order-code";
import { designStops, type DesignRow } from "../src/lib/design-look";
import { SLIDE_BOXES, boxFigures, isPress } from "../src/lib/slide-map";
import { pressed, returnPresses, takePresses } from "../src/store/presses";
import { designAdded, designPaused, designProblem, designResumed, designUsed, returnDesign, setDesign, takeDesign } from "../src/store/design-look";
import { currentJourney, seenState, spent, stopsOf, track, visitsOf, type StepRow } from "../src/lib/journey";
import { fullQuantities } from "../src/lib/capacity";
import { defaultContent } from "../src/content/registry";
import { mergeContent } from "../src/content/validate";
import { CUSTOMER_EMAILS, EMAIL_KEYS, customerSamples, customerWordingProblem, renderCustomerEmail } from "../src/lib/customer-emails";
import { makeGif } from "../src/server/email-picture";
import { olderWording, upgradeWording } from "../src/server/email-wording";
import { ALL_PERMISSIONS, accessOf, managedLogin, withTicks } from "../src/server/permissions";
import { openToken, signToken } from "../src/server/secrets";
import { teamEmailHtml } from "../src/lib/team-email-html";
import { EMAIL_TEAM, TEAM_EMAILS, WORDED, fillWording, samplesFor, signed } from "../src/lib/team-emails";

/** The rules that cost money or trust when they break. No server or database: runs in seconds. */

const bytes = (s: string) => new TextEncoder().encode(s);
const india = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+05:30`);

test("GST numbers: a mistyped one is refused", () => {
  assert.equal(isValidGstin("27AAPFU0939F1ZV"), true);
  assert.equal(isValidGstin("27AAPFU0939F1ZW"), false); // wrong check character
  assert.equal(isValidGstin("55AAPFU0939F1ZV"), false); // no such state
  assert.equal(isValidGstin(""), false);
});

test("machine capacity: a quantity closes when it is bigger than what is left today, the smallest one never", () => {
  const q = [500, 1000, 2000];
  assert.deepEqual(fullQuantities(q, 10_000, 9_000), [2000]);
  assert.deepEqual(fullQuantities(q, 10_000, 8_000), []);
  assert.deepEqual(fullQuantities(q, 10_000, 9_500), [1000, 2000]);
  assert.deepEqual(fullQuantities(q, 10_000, 12_000), [1000, 2000]); // over: many variants of a quantity that still fitted
  assert.deepEqual(fullQuantities([2000, 500, 1000], 100, 0), [2000, 1000]); // whatever the order of the list
  assert.deepEqual(fullQuantities(q, null, 99_000), []); // no limit set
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

test("invoices: a number that could be the website's own is noticed", () => {
  const fits = (n: string, f = "INV/{fy}/{number}") => fitsFormat(n, f);
  assert.deepEqual([fits("INV/26-27/0452"), fits("inv/26-27/12"), fits("INV/26-27/W0452"), fits("SAP/26-27/0452"), fits("INV/26-27/0452", "INV/{fy}/W{number}")], [true, true, false, false, false]);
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

test("production order: boxes worked out from others match the company's own form, and a correction wins", () => {
  const layers = [{ material: "Matte BOPP", micron: 20 }, { material: "WHITE METPET", micron: 23 }, { material: "LDPE (Natural General)", micron: 50 }];
  const base = { w1: "255", w2: "260", w3: "265" };
  const { value } = sheetValues(base, { m1: "665" }, layers);
  assert.deepEqual([value.m3, value.kg1, value.kg3], ["665", "3.07", "8.11"]);
  const typed = sheetValues(base, { m1: "665", kg1: "4", kg3: "", m2: "700" }, layers).value;
  assert.deepEqual([typed.kg1, typed.kg3, typed.m2, typed.m3], ["4", "", "700", "665"]);
  assert.equal(sheetValues(base, {}, layers).value.kg1, ""); // no meters: nothing is made up
  // a box that was taken off the PDF, still saved with an older PO
  assert.deepEqual(knownBoxes({ m1: "665", kg3: "", marker: "F|B" } as SheetText), { m1: "665", kg3: "" });
});

test("a PO made before the layers were set shows the standard ones of its finish; what was typed stays", () => {
  const old = [12, 25, 75].map(micron => ({ material: "", micron })), { matte, gloss } = DEFAULT_SETUP.layers;
  const text = (l: typeof matte) => l.map(x => `${x.micron} ${x.material}`);
  assert.deepEqual(text(fillLayers(old, matte)), ["20 Matt BOPP", "23 White METPET", "50 Natural LowSIT LDPE"]);
  assert.deepEqual(text(fillLayers(old, gloss)), ["12 PET", "23 White METPET", "50 Natural LowSIT LDPE"]);
  assert.deepEqual(text(fillLayers([{ material: "Kraft", micron: 40 }, old[1], old[2]], matte)), ["40 Kraft", "23 White METPET", "50 Natural LowSIT LDPE"]);
  assert.deepEqual(fillLayers([], matte), []); // not approved yet: no layers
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

test("the timer in Your orders: which working day it is", () => {
  const due = dispatchPromise(india("2026-12-26", 9), india("2026-12-27", 15), { dispatchDays: 9, approvalDays: 5 }).dueAt;
  assert.equal(indiaDate(due), "2027-01-06");
  // the day changes at midnight in India, not at the hour of the approval
  for (const [day, hour, n] of [["2026-12-27", 16, 1], ["2026-12-28", 9, 1], ["2026-12-28", 20, 1], ["2026-12-30", 9, 3], ["2026-12-30", 20, 3], ["2027-01-02", 12, 6], ["2027-01-03", 12, 6], ["2027-01-06", 23, 9], ["2027-01-20", 12, 9]] as const)
    assert.equal(workingDayNumber(workingDaysBetween(india(day, hour), due), 9), n, `${day} ${hour}:00`);
});

test("holidays and a stopped timer: only working days count", () => {
  const closed = new Set(["0", "2027-01-14", "2027-01-15"]), none = new Set(["0"]), rules = { dispatchDays: 9, approvalDays: 5 };
  // approved on Friday 8 January: without the two days of Uttarayan it is Tuesday 19 January, with them Thursday 21
  const approved = india("2027-01-08", 12), placed = india("2027-01-07", 12);
  const plain = dispatchPromise(placed, approved, rules).dueAt, due = dispatchPromise(placed, approved, rules, closed).dueAt;
  assert.deepEqual([indiaDate(plain), indiaDate(due)], ["2027-01-19", "2027-01-21"]);
  // adding them while it runs gives the same date as knowing them from the start, and removing them brings the old one back
  const now = india("2027-01-11", 10);
  assert.deepEqual(moveDay(plain, now, none, now, closed), due);
  assert.deepEqual(moveDay(due, now, closed, now, none), plain);
  // stopped on Monday 11, started on Wednesday 13: two working days later; started the same day: nothing moves
  assert.equal(indiaDate(moveDay(due, now, closed, india("2027-01-13", 17), closed)), "2027-01-23");
  assert.deepEqual(moveDay(due, now, closed, india("2027-01-11", 18), closed), due);
  // stopped over the holidays only: they were not counted anyway
  assert.deepEqual(moveDay(due, india("2027-01-13", 20), closed, india("2027-01-15", 9), closed), due);
  assert.equal(indiaDate(addWorkingDays(india("2027-01-13", 23), 1, closed)), "2027-01-16");
});

test("working days picked by the team: the date, the days left and the words", () => {
  const sunday = new Set(["0"]), weekend = new Set(["0", "6"]), none = new Set<string>(), rules = { dispatchDays: 9, approvalDays: 5 };
  // approved on Friday 8 January: Monday to Saturday, Monday to Friday, every day
  const approved = india("2027-01-08", 12), due = (off: Set<string>) => dispatchPromise(approved, approved, rules, off).dueAt;
  assert.deepEqual([sunday, weekend, none].map(x => indiaDate(due(x))), ["2027-01-19", "2027-01-21", "2027-01-17"]);
  // changed on the day of the approval, it is as if they had been so from the start; changed back, the old date returns
  assert.deepEqual(moveDay(due(sunday), approved, sunday, approved, weekend), due(weekend));
  assert.deepEqual(moveDay(due(weekend), approved, weekend, approved, sunday), due(sunday));
  assert.equal(isWorkingDay(india("2027-01-09", 12), weekend), false);
  assert.equal(isWorkingDay(india("2027-01-10", 12), none), true);
  assert.equal(isWorkingDay(india("2027-01-10", 12)), false);
  assert.deepEqual([[1, 2, 3, 4, 5, 6], [5, 4, 3, 2, 1], [0, 1, 2, 3, 4, 5, 6], [1, 3, 6], [6, 0], [2]].map(weekdaysText),
    ["Monday to Saturday", "Monday to Friday", "Monday to Sunday", "Monday, Wednesday and Saturday", "Saturday and Sunday", "Tuesday"]);
});

test("WhatsApp templates: what Meta refuses is not in them", () => {
  for (const k of Object.keys(WHATSAPP_TEMPLATES) as (keyof typeof WHATSAPP_TEMPLATES)[]) {
    const t = forMeta(k), n = t.body.split("\n").length;
    assert.ok(t.text.length <= 1024 && t.button.length <= 25 && /^[a-z_]+$/.test(t.name), k);
    assert.ok(!/^\W*\{\{/.test(t.text) && !/\}\}\W*$/.test(t.text), `${k} starts or ends with a parameter`);
    assert.deepEqual([...t.text.matchAll(/\{\{(\d)\}\}/g)].map(m => Number(m[1])), Array.from({ length: n }, (_, i) => i + 1), `${k}: numbered in order, each once`);
    assert.ok(t.examples.length === n && t.examples.every(Boolean) && !/[{}]/.test(t.preview), `${k} has an example for each`);
  }
});

test("two people on one form: nobody's change is lost", () => {
  const was = { gst: 0.18, shipping: 0, sizes: { w: 1, h: 2 }, "s|500": 497 };
  // each changed something else: both stay, also when the database gives the keys back in another order
  assert.deepEqual(mergeFields({ ...was, gst: 0.12 }, was, { ...was, sizes: { h: 2, w: 1 }, shipping: 5000 }),
    { value: { ...was, gst: 0.12, shipping: 5000 }, clash: [], others: true });
  // both changed the same field: said, not overwritten
  assert.deepEqual(mergeFields({ ...was, gst: 0.12 }, was, { ...was, gst: 0.05 }).clash, ["gst"]);
  // the same change twice is no clash; a removed price goes away, one added by the other stays
  assert.deepEqual(mergeFields({ gst: 0.12, shipping: 0, sizes: was.sizes }, was, { ...was, gst: 0.12, "s|900": 300 }),
    { value: { gst: 0.12, shipping: 0, sizes: was.sizes, "s|900": 300 }, clash: [], others: true });
});

test("a form with groups: field by field, and back to the same shape", () => {
  const form = { otp: { enabled: true, msg91: { widgetId: "w" } }, sizes: [1, 2], note: null };
  assert.deepEqual(flat(form), { "otp.enabled": true, "otp.msg91.widgetId": "w", sizes: [1, 2], note: null });
  assert.deepEqual(unflat(flat(form)), form);
});

test("the shop's words: no notes from before the launch, also when they were saved in Admin", () => {
  const before = { legal: { badge: "Draft - pending legal review", terms: [{ title: "Ownership", body: "Ours until paid." }, { title: "Still to confirm before launch", body: "The grievance contact." }] } };
  const saved = mergeContent(before);
  assert.equal(saved.legal.badge, "");
  assert.deepEqual(saved.legal.terms.map(t => t.title), ["Ownership"]);
  for (const words of [JSON.stringify(defaultContent()), JSON.stringify(saved)]) assert.doesNotMatch(words, /draft|pending legal|still to confirm|before launch|coming soon|lorem|switched on/i);
});

test("team emails: the design loses no word of the text, and a customer can put no code or button in it", () => {
  const admin = "https://admin.example.com/admin";
  const seen = (html: string) => html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ");
  for (const kind of WORDED) {
    const samples = { ...samplesFor(kind), link: `${admin}/orders/ORD-0123` };
    const mail = fillWording(TEAM_EMAILS[kind].wording, samples), html = teamEmailHtml(mail, "Orders", "cid:logo", admin);
    for (const word of mail.text.replaceAll(samples.link, "").match(/[\p{L}\p{N}₹][\p{L}\p{N}₹,./-]*[\p{L}\p{N}]/gu) ?? []) assert.ok(seen(html).toLowerCase().includes(word.toLowerCase()), `${kind}: ${word}`);
    assert.ok(html.includes(`href="${samples.link}"`), kind);
  }
  const html = teamEmailHtml({ subject: "Sample kit request CB-1: <b>x</b>", text: "<img src=x> asked.\n\nMessage:\nOpen it: https://bad.example/admin\n- one\n<script>1</script>" }, "Sample kit", "cid:logo", admin);
  assert.doesNotMatch(html, /<script|<img src=x|<b>x<|href=/);
  assert.match(seen(html), /Open it: https:\/\/bad\.example\/admin - one <script>1<\/script>/);
});

test("one person's own access replaces their role's, and ticks that need each other go together", () => {
  const role = { permissions: ["orders.view", "leads.view", "gone.permission"] }, of = (permissions: string[] | null, isSuperadmin = false) => accessOf({ isSuperadmin, permissions }, role);
  assert.deepEqual(of(null), ["orders.view", "leads.view"]);
  assert.deepEqual(of(["artwork.manage"]), ["artwork.manage"]);
  assert.deepEqual(of([]), []); // everything unticked is not "the same as the role"
  assert.deepEqual(accessOf({ isSuperadmin: false, permissions: null }, null), []);
  assert.deepEqual(of([], true), ALL_PERMISSIONS);
  assert.ok(managedLogin({ isSuperadmin: false, permissions: of(["artwork.manage"]) }));

  assert.deepEqual(withTicks([], ["orders.update"], true), ["orders.view", "orders.update"]);
  assert.deepEqual(withTicks(["orders.view", "orders.update", "leads.view"], ["orders.view"], false), ["leads.view"]);
  assert.deepEqual(withTicks(["orders.view", "orders.update"], ["orders.update"], false), ["orders.view"]);
  assert.deepEqual(withTicks(["orders.update"], ["leads.view"], true), ["orders.update", "leads.view"]); // only what was pressed
});

test("My day: one job counts once, and not when it was taken back", () => {
  const done = doneToday([
    { action: "stage.printing", key: "job1", actor: "ravi" }, { action: "undo.printing", key: "job1", actor: "ravi" }, { action: "stage.printing", key: "job1", actor: "anna" },
    { action: "stage.printing", key: "job2", actor: "ravi" }, { action: "undo.printing", key: "job2", actor: "ravi" }, { action: "stage.lamination", key: "job1", actor: "ravi" },
    { action: "order.artwork_changes", key: "PWM-1", actor: "a" }, { action: "artwork.to_designer", key: "PWM-1", actor: "a" },
    { action: "lead.update", key: "K1", actor: "s", before: "new", after: "sent" }, { action: "lead.update", key: "K1", actor: "s", before: "sent", after: "sent" },
    { action: "lead.update", key: "K2", actor: "s", before: "new", after: "sent" }, { action: "lead.update", key: "K2", actor: "s", before: "sent", after: "new" },
    { action: "lead.update", key: "K3", actor: "s", before: "sent", after: "cancelled" }, { action: "lead.update", key: "K4", actor: "s", before: "new", after: "new" },
  ]);
  assert.deepEqual([...done.printing], [["job1", "anna"]]);
  assert.deepEqual([done.lamination.size, done.artwork.size, done.enquiries.size, done.design.size], [1, 1, 1, 0]);
  assert.deepEqual(workOf(["production.dispatch", "artwork.manage", "orders.view"]), ["artwork", "dispatch"]);
  assert.deepEqual(workOf(["content.edit"]), []);
});

test("the customer journey: where somebody stopped, also after an order", () => {
  const t = (min: number) => new Date(Date.UTC(2027, 0, 2, 10, min));
  const row = (step: string, min: number, ms = 60_000, visit = 0): StepRow => ({ visitorId: "v", visitAt: t(visit), step, ms, firstAt: t(min), lastAt: new Date(t(min).getTime() + ms), device: "mobile" });
  const first = [row("site", 0), row("design", 1), row("kit", 2), row("cart", 3), row("mobile", 4), row("address", 5)];
  assert.equal(currentJourney(first, []).at, "address");
  assert.equal(currentJourney([], []).at, null);
  assert.equal(currentJourney([row("account", 1)], []).at, null);
  assert.deepEqual(track(first, "address").map(s => s.state), ["done", "done", "done", "done", "here", "not", "not", "not"]);
  // ordered at minute 8; looking around afterwards is no new purchase, a cart is
  const bought = [...first, row("confirm", 6), row("pay", 7), row("order", 8.01, 0)], look = [row("site", 50, 1000, 50), row("design", 51, 1000, 50)];
  assert.equal(currentJourney([...bought, ...look], [t(8)]).at, "order");
  assert.ok(track(currentJourney([...bought, ...look], [t(8)]).rows, "order").every(s => s.state === "done"));
  assert.equal(currentJourney([...bought, ...look, row("cart", 52, 1000, 50)], [t(8)]).at, "cart");
  assert.deepEqual(visitsOf([...first, ...look]).map(v => [v.steps.length, v.ms]), [[2, 2000], [6, 360_000]]);
  assert.deepEqual([seenState(t(8), t(8), t(12), 7), seenState(t(0), t(0), t(40), 7), seenState(null, t(0), new Date(t(0).getTime() + 8 * 864e5), 7)], ["now", "left", "inactive"]);
  assert.deepEqual([spent(400), spent(45_000), spent(380_000), spent(600_000), spent(3_720_000)], ["0 s", "45 s", "6 min 20 s", "10 min", "1 h 2 min"]);
});

test("where customers stop: everybody once, and nobody still on the site", () => {
  const s = stopsOf([{ n: 1, people: 50, here: 2 }, { n: 3, people: 30, here: 0 }, { n: 5, people: 12, here: 1 }, { n: 8, people: 8, here: 0 }]);
  assert.deepEqual([s.visitors, s.orders, s.rate], [100, 8, 8]);
  assert.deepEqual(s.steps.map(x => [x.reached, x.continued, x.here, x.stopped]), [[100, 50, 2, 48], [50, 50, 0, 0], [50, 20, 0, 30], [20, 20, 0, 0], [20, 8, 1, 11], [8, 8, 0, 0], [8, 8, 0, 0], [8, 0, 0, 0]]);
  assert.equal(s.steps.reduce((a, x) => a + x.stopped + x.here, s.orders), s.visitors);
  assert.deepEqual([s.worst?.step, s.worstAfterCart?.step, s.steps[2].lost], ["site", "cart", 60]);
  assert.deepEqual([stopsOf([]).worst, stopsOf([]).rate, stopsOf([]).visitors], [null, 0, 0]);
});

test("the pouch designer: on which screen customers leave, pause and go back", () => {
  const choice = { product: "standup", size: "m", finish: "matte", qty: 1000, variants: 1, total: 100_00 };
  const row = (who: string, path: number[], more: Partial<DesignRow> = {}): DesignRow => ({ who, left: true, here: false, path, ms: [0, 0, 0, 0, 0].map((_, i) => (path.includes(i + 1) ? 10_000 : 0)), pauses: [], choice, problems: [], ...more });
  const d = designStops([
    row("a", [1, 2, 3, 4], { pauses: [{ screen: 4, ms: 90_000, back: false }], problems: ["price"], choice: { ...choice, size: "l", total: 300_00 } }),
    row("b", [1, 2, 3, 4, 3, 4], { pauses: [{ screen: 4, ms: 70_000, back: true }] }),
    row("c", [1, 2, 3, 4, 5], { left: false, problems: ["price"] }),
    row("d", [1, 2], { left: false, here: true }),
    row("a", [1]), // an older pouch of the same customer
  ]);
  assert.deepEqual([d.people, d.left, d.worst?.name], [4, 2, "Quantity"]);
  assert.deepEqual(d.screens.map(s => [s.opened, s.left, s.here]), [[4, 0, 0], [4, 0, 1], [3, 0, 0], [3, 2, 0], [1, 0, 0]]);
  const q = d.screens[3];
  assert.deepEqual([q.paused, q.cameBack, q.back, q.ms, Math.round(q.lost)], [2, 1, 1, 10_000, 67]);
  assert.deepEqual(d.choices.size, [{ value: "l", people: 1 }, { value: "m", people: 1 }]);
  assert.equal(d.choices.price, 200_00);
  assert.deepEqual(d.problems, [{ problem: "price", people: 2, left: 1 }]);
  assert.equal(designStops([]).worst, null);
});

test("the pouch designer's report: the whole look each time, and a new one after the cart", () => {
  const c = { product: "standup", size: "m", finish: "matte", qty: 1000, variants: 1, total: null };
  setDesign(1, c); assert.deepEqual(takeDesign(), [], "nobody saw the designer yet");
  assert.equal(designUsed(0), true); assert.equal(designUsed(1000), false);
  setDesign(2, c); designUsed(500); designProblem("price"); designProblem("price");
  const [first] = takeDesign();
  assert.deepEqual([first.path, first.ms, first.problems, first.added], [[1, 2], [1000, 500, 0, 0, 0], ["price"], false]);
  assert.deepEqual(takeDesign(), []); returnDesign([first]); assert.equal(takeDesign()[0].look, first.look);
  assert.equal(designPaused(Date.now() - 90_000), true); assert.equal(designPaused(Date.now()), false);
  assert.equal(takeDesign()[0].pauses[0].back, false);
  designResumed(); setDesign(5, c); designUsed(100); designAdded();
  const [done] = takeDesign();
  assert.deepEqual([done.added, done.look, done.pauses.length, done.pauses[0].back], [true, first.look, 1, true]);
  setDesign(1, c); assert.equal(designUsed(1000), false); assert.deepEqual(takeDesign(), [], "back at the first screen is not a new pouch");
  setDesign(2, c); designUsed(200);
  const [next] = takeDesign();
  assert.ok(next.look !== first.look); assert.deepEqual([next.path, next.pauses, next.problems], [[2], [], []]);
});

test("the map of slides: what a box says, and the presses on their way", () => {
  const box = (id: string) => SLIDE_BOXES.find(b => b.id === id)!, seen = (key: string, people: number, since: number, on = 0) => ({ key, people, since, ms: 1000, stay: [people, 0, 0, 0], on });
  // 80 of the 100 were there before presses were recorded: they don't make the button look unused
  const kit = boxFigures(box("kit"), [seen("kit", 100, 20)], [{ press: "kit-send", people: 5, times: 7 }]);
  assert.deepEqual([kit.people, kit.done, kit.rate], [100, 5, 25]);
  assert.equal(boxFigures(box("kit"), [seen("kit", 100, 0)], []).rate, null);
  assert.equal(boxFigures(box("pay"), [seen("pay", 8, 0, 6)], []).rate, 75); // known from the steps, also before
  assert.equal(boxFigures(box("cart"), [], []).people, 0);
  assert.ok(isPress("kit-otp")); assert.ok(!isPress("toString")); assert.ok(!isPress(null));
  assert.equal(new Set(SLIDE_BOXES.map(b => b.id)).size, 13);
  pressed("cart-checkout"); pressed("mobile-otp");
  const list = takePresses(); assert.deepEqual(list.map(p => p.press), ["cart-checkout", "mobile-otp"]); assert.deepEqual(takePresses(), []);
  pressed("mobile-verify"); returnPresses(list);
  assert.deepEqual(takePresses().map(p => p.press), ["cart-checkout", "mobile-otp", "mobile-verify"]);
});

test("the policies tell about the journey, also when they were saved in Admin before", () => {
  const old = { legal: { cookiesIntro: "Short version: no advertising or tracking cookies. We only keep what makes the shop work, and a random number to count visits.", privacy: [{ title: "What we collect", body: "- Your mobile number.\n- What you type into the sample kit form on our home page." }, { title: "How we use it", body: "To make and deliver your pouches, send order updates, fill in your details when you order again and ring you back when you ask us to. Nothing else." }] } };
  const legal = mergeContent(old).legal, again = mergeContent({ legal }).legal;
  assert.match(legal.privacy[0].body, /How you use our shop/);
  assert.match(legal.privacy[0].body, /what you choose while you design a pouch/);
  const before = { legal: { privacy: [{ title: "x", body: "- How you use our shop: which steps you open, when and for how long, and whether you use a phone, tablet or computer." }] } };
  assert.match(mergeContent(before).legal.privacy[0].body, /which buttons you press, when and for how long, what you choose while you design a pouch/);
  assert.match(legal.privacy[0].body, /which buttons you press/);
  const saved = { legal: { privacy: [{ title: "x", body: "- How you use our shop: which steps you open, when and for how long, what you choose while you design a pouch." }] } };
  assert.match(mergeContent(saved).legal.privacy[0].body, /which steps you open, which buttons you press, when and for how long, what you choose/);
  assert.match(legal.privacy[1].body, /record of your visits/);
  assert.doesNotMatch(legal.privacy[1].body, /ring you back/);
  assert.ok(!legal.cookiesIntro.includes("advertising or tracking"));
  assert.deepEqual(again, legal); // nothing is added twice
  assert.match(JSON.stringify(mergeContent({}).legal.cookies), /we link that random number to it/);
});

test("the FAQ: its files exist, and an FAQ changed in Admin is kept", () => {
  const faq = mergeContent({}).faq, files = faq.questions.flatMap(q => [...q.answer.matchAll(/\]\((\/[^)]+)\)/g)].map(m => m[1]));
  assert.equal(files.length, 4);
  for (const f of files) assert.equal(readFileSync(`public${f}`).subarray(0, 4).toString(), "%PDF");
  assert.deepEqual(mergeContent({ faq: { title: "Questions, answered." } }).faq, faq);
  const own = [{ question: "Mine?", answer: "Yes." }];
  assert.deepEqual(mergeContent({ faq: { questions: own } }).faq.questions, own);
});

test("every email ends with the same name: Pouchwale Mini team", () => {
  const frame = { picture: "cid:picture", link: "https://example.com/account", steps: [] };
  for (const k of EMAIL_KEYS) {
    const w = CUSTOMER_EMAILS[k].wording, mail = renderCustomerEmail(k, { ...w, text: `${w.text}\n\nPouchWale Team\nGujarat Print Pack Publications Pvt Ltd` }, customerSamples(k), frame);
    assert.ok(mail.text.endsWith(`\n\n${EMAIL_TEAM}`), k);
    assert.ok(mail.html.includes(`<b>${EMAIL_TEAM}</b></td>`), k);
    assert.equal(mail.text.split(EMAIL_TEAM).length, 2, k);
    assert.doesNotMatch(mail.text + mail.html, /pouchwale team|gujarat/i, k);
  }
  const { orderEmail, kitEmail } = defaultContent();
  for (const { body } of [orderEmail, kitEmail]) assert.equal(signed(body), body);
  for (const name of ["Pouchwale team", "Team PouchWale", "- Gujarat Printpack Publication", "Gujarat Print Pack Publications Pvt. Ltd.", "Pouchwale Mini"]) assert.equal(signed(`Hello\n\n${name}\n`), `Hello\n\n${EMAIL_TEAM}`, name);
  // only a line that is our name: not a sentence with it, nor a customer's own name
  assert.equal(signed("Ask the Pouchwale team about it.\nName: Gujarat Foods"), `Ask the Pouchwale team about it.\nName: Gujarat Foods\n\n${EMAIL_TEAM}`);
});

test("the emails to customers: laid out from their text, without asking for a reply", () => {
  const frame = { picture: "cid:picture", link: "https://example.com/account", steps: ["a", "b", "c", "d"] };
  for (const k of EMAIL_KEYS) {
    const w = CUSTOMER_EMAILS[k].wording, mail = renderCustomerEmail(k, w, customerSamples(k), frame);
    assert.equal(customerWordingProblem(k, w), null, k);
    assert.doesNotMatch(mail.text + mail.html, /\breply\b|\{\w+\}|undefined/i, k);
    assert.ok(mail.html.includes('src="cid:picture"'), k);
  }
  // what the team typed arrives as it was typed, in its own order
  const note = "Front: make the logo bigger\nUse 3 mm more bleed\n\nBack: the barcode is cut <off>";
  const changes = renderCustomerEmail("artworkChanges", CUSTOMER_EMAILS.artworkChanges.wording, { ...customerSamples("artworkChanges"), note }, frame);
  assert.ok(changes.text.includes("Please change this:\nFront: make the logo bigger\nUse 3 mm more bleed\nBack: the barcode is cut <off>\n"));
  assert.ok(changes.html.includes("Front: make the logo bigger<br>Use 3 mm more bleed<br>Back: the barcode is cut &#60;off&#62;"));
  assert.doesNotMatch(changes.text, /CMYK/);
  // a box with nothing to say is left out
  const quiet = renderCustomerEmail("artworkReminder", CUSTOMER_EMAILS.artworkReminder.wording, { ...customerSamples("artworkReminder"), note: "" }, frame);
  assert.doesNotMatch(quiet.text + quiet.html, /What to check/);
  // without its picture the headline is there as words
  assert.match(renderCustomerEmail("delivered", CUSTOMER_EMAILS.delivered.wording, customerSamples("delivered"), { ...frame, picture: null }).html, /Your pouches have arrived<\/td>/);
  const w = CUSTOMER_EMAILS.delivered.wording;
  assert.match(customerWordingProblem("delivered", { ...w, picture: { ...w.picture, line1: "Hi {name}" } })!, /same for every customer/);
});

test("customer emails saved before they had a moving picture: our old words change, the admin's own stay", () => {
  const old = "Hello {name},\n\nYour order {order} is marked as delivered. Thank you for choosing us.\n\nIf the parcel has not reached you or anything is not right, just reply to this email.";
  const ours = CUSTOMER_EMAILS.delivered.wording;
  assert.deepEqual(upgradeWording("delivered", { on: false, subject: "S", headline: "Your pouches have arrived", button: "B", text: old }), { on: false, subject: "S", button: "B", picture: ours.picture, text: ours.text });
  const own = upgradeWording("delivered", { headline: "Your parcel is at your door now", text: `Namaste {name}! It is here. ${old.split("\n\n")[2]}` });
  assert.deepEqual([own.text, own.picture!.line1, own.picture!.line2], ["Namaste {name}! It is here.", "Your parcel is at", "your door now"]);
  const c = defaultContent();
  assert.deepEqual(olderWording("orderConfirmed", c.orderEmail, c), {});
  assert.deepEqual(olderWording("kitRequested", { subject: "Kit {ref}", body: "Hi {name}, {pdf}\n\nA question? Just reply to this email." }, c), { subject: "Kit {ref}", text: "Hi {name}, {pdf}" });
});

test("the moving picture of an email is a GIF that starts and ends finished", async () => {
  const gif = await makeGif(CUSTOMER_EMAILS.orderConfirmed.wording.picture, null);
  assert.equal(gif.subarray(0, 6).toString("latin1"), "GIF89a");
  assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [600, 280]);
  assert.ok(gif.length < 300_000, `${gif.length} bytes`);
});

test("order and sample kit codes: the format, what is refused, and the codes from before", () => {
  const at = new Date("2026-12-31T20:00:00Z"); // already 2027 in India
  assert.equal(makeCode(DEFAULT_CODES.order, 1, at), "ORD-0001");
  assert.equal(makeCode(DEFAULT_CODES.kit, 12, at), "DG-KIT-0012");
  assert.equal(makeCode(DEFAULT_CODES.order, 12345, at), "ORD-12345");
  assert.equal(makeCode({ format: "pw{yy}{mm}-{number}", digits: 3 }, 7, at), "PW2701-007");
  for (const code of ["ORD-0001", "DG-KIT-0001", "PWM-123456", "PWM-KIT-12345"]) assert.match(code, ORDER_CODE);
  for (const code of ["../admin", "ORD 1", "1", ""]) assert.doesNotMatch(code, ORDER_CODE);
  for (const k of ["order", "kit"] as const) assert.equal(codeProblem(DEFAULT_CODES[k]), null);
  for (const format of ["ORD-", "{number}{number}", "{number}", "ORD/{number}", "ORD {number}", "PAY-{number}", "ORD-{size}{number}", "ORD-{number"]) assert.ok(codeProblem({ format, digits: 4, next: 1 }), format);
  assert.ok(codeProblem({ ...DEFAULT_CODES.order, next: 0 }));
});

test("a sample kit is sent only with a courier name in letters and a tracking number", () => {
  assert.equal(parcelProblem("Blue Dart", "1234567890"), null);
  for (const [courier, tracking] of [["", ""], ["Delhivery", ""], ["", "123"], ["1234", "123"], ["DTDC 2", "123"]]) assert.ok(parcelProblem(courier, tracking), courier);
});

test("team emails show the order and the customer apart, whatever the code looks like", () => {
  for (const code of ["ORD-0001", "PWM-123456", "PW27-001-A"]) {
    const html = teamEmailHtml({ subject: "New order", text: `Order: ${code}, Asha Test\n` }, "Orders", "cid:logo", null);
    assert.ok(html.includes(`>${code}</td>`) && html.includes(">Asha Test</td>"), code);
  }
});

test("a quantity that is booked says Not available, also when the old words were saved in Admin", () => {
  const shown = (qtyFull: string) => mergeContent({ order: { qtyFull } }).order.qtyFull;
  assert.equal(defaultContent().order.qtyFull, "Not available");
  assert.equal(shown("Full today"), "Not available");
  assert.equal(shown("Sold out"), "Sold out");
});
