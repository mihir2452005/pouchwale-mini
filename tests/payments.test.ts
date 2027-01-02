import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { before, beforeEach, test } from "node:test";

/** The customer's window said "paid": what our server makes of it. Razorpay is a stand-in; nothing leaves this computer. */

const need = createRequire(path.join(process.cwd(), "package.json"));
const noVisitor = async () => { throw new Error("no visitor here"); };
for (const [name, exports] of Object.entries({
  "next/navigation": { redirect: () => { throw new Error("redirect"); } },
  "next/headers": { headers: noVisitor, cookies: noVisitor, draftMode: async () => ({ isEnabled: false }) },
  "next/cache": { cacheLife: () => {}, cacheTag: () => {} },
  "next/server": { after: () => {} },
})) need.cache[need.resolve(name)] = { exports, loaded: true } as NodeJS.Module;
delete process.env.DATABASE_URL;

const cfg = { keyId: "rzp_test_check", keySecret: "saved-secret" };
const due = { ref: "PWM-900001", razorpayOrderId: "order_A", amount: 19_900, paid: false, paymentId: null };
const reply = (secret: string, order = "order_A", id = "pay_A") =>
  ({ razorpay_order_id: order, razorpay_payment_id: id, razorpay_signature: createHmac("sha256", secret).update(`${order}|${id}`).digest("hex") });

let pay: typeof import("../src/server/payments"), asked = 0;
let answer: { status: number; body: Record<string, unknown> } | "down";
const paid = { id: "pay_A", order_id: "order_A", amount: 19_900, currency: "INR", status: "captured" };
globalThis.fetch = async () => {
  asked++;
  if (answer === "down") throw new TypeError("fetch failed");
  return new Response(JSON.stringify(answer.body), { status: answer.status });
};
before(async () => { pay = await import("../src/server/payments"); });
beforeEach(() => { asked = 0; answer = { status: 200, body: paid }; });

test("a right signature: confirmed, and a payment that is already ours is not asked about again", async () => {
  assert.equal(await pay.checkPayment(cfg, due, reply("saved-secret")), "captured");
  assert.equal(asked, 1);
  assert.equal(await pay.checkPayment(cfg, { ...due, paid: true, paymentId: "pay_A" }, reply("saved-secret")), "captured");
  assert.equal(asked, 1);
});

test("signed with another Key Secret, but the customer did pay: confirmed by Razorpay or its webhook", async () => {
  assert.equal(await pay.checkPayment(cfg, due, reply("newer-secret")), "captured");
  assert.equal(await pay.checkPayment(cfg, { ...due, paid: true, paymentId: "pay_A" }, reply("newer-secret")), "captured");
  assert.equal(asked, 1);
  answer = "down";
  assert.equal(await pay.checkPayment(cfg, due, reply("newer-secret")), "unknown");
});

test("a made-up payment is refused", async () => {
  const wrong = reply("made-up");
  assert.equal(await pay.checkPayment(cfg, due, reply("saved-secret", "order_B")), "mismatch");
  for (const body of [{ ...paid, order_id: "order_B" }, { ...paid, amount: 100 }, { ...paid, currency: "USD" }, { ...paid, status: "failed" }, { ...paid, status: "created" }, { ...paid, status: "refunded" }]) {
    answer = { status: 200, body };
    assert.equal(await pay.checkPayment(cfg, due, wrong), "mismatch", JSON.stringify(body));
  }
  answer = { status: 400, body: { error: { description: "The id provided does not exist" } } };
  assert.equal(await pay.checkPayment(cfg, due, wrong), "mismatch");
  // an order paid by someone's real payment is not opened with another id
  assert.equal(await pay.checkPayment(cfg, { ...due, paid: true, paymentId: "pay_REAL" }, wrong), "mismatch");
});
