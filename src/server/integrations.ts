import "server-only";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "./db";
import { badRequest } from "./errors";
import { decryptSecret, encryptSecret, hasSettingsSecret } from "./secrets";

/**
 * Payment (Razorpay) and phone OTP (miniOrange) settings, entered in Admin → Payments & OTP.
 * Stored in `settings` under "integrations"; every secret is encrypted (see secrets.ts) and never sent back to the browser.
 */

export const PHONE_FORMATS = { plus91: "+919876543210", cc91: "919876543210", plain: "9876543210" } as const;
type PhoneFormat = keyof typeof PHONE_FORMATS;

type Stored = {
  otp: { enabled: boolean; customerKey: string; apiKey: string | null; phoneFormat: PhoneFormat };
  payments: { enabled: boolean; keyId: string; keySecret: string | null; webhookSecret: string | null };
};

const EMPTY: Stored = {
  otp: { enabled: false, customerKey: "", apiKey: null, phoneFormat: "plus91" },
  payments: { enabled: false, keyId: "", keySecret: null, webhookSecret: null },
};

async function readStored(): Promise<Stored> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings)
    .where(eq(schema.settings.key, "integrations")).limit(1);
  const v = (row?.value ?? {}) as Partial<Stored>;
  return { otp: { ...EMPTY.otp, ...v.otp }, payments: { ...EMPTY.payments, ...v.payments } };
}

/** Last 4 characters only, so an admin can tell which key is saved. */
const hint = (sealed: string | null) => {
  if (!sealed) return null;
  try { return `••••${decryptSecret(sealed).slice(-4)}`; } catch { return "saved, but unreadable: enter it again"; }
};

export const keyMode = (keyId: string): "live" | "test" | null => (keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null);

/** What the admin screen shows: switches and key ids, secrets only as "••••abcd". */
export async function getIntegrationsView() {
  const s = await readStored();
  return {
    secretReady: hasSettingsSecret(),
    otp: { enabled: s.otp.enabled, customerKey: s.otp.customerKey, phoneFormat: s.otp.phoneFormat, apiKey: hint(s.otp.apiKey) },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId, mode: keyMode(s.payments.keyId),
      keySecret: hint(s.payments.keySecret), webhookSecret: hint(s.payments.webhookSecret),
    },
  };
}
export type IntegrationsView = Awaited<ReturnType<typeof getIntegrationsView>>;

const secretInput = z.string().trim().max(200).optional(); // empty = keep the saved one
export const IntegrationsInput = z.object({
  otp: z.object({
    enabled: z.boolean(),
    customerKey: z.string().trim().max(100).regex(/^[0-9A-Za-z_-]*$/, "The miniOrange Customer Key has only letters and numbers."),
    apiKey: secretInput,
    phoneFormat: z.enum(Object.keys(PHONE_FORMATS) as [PhoneFormat, ...PhoneFormat[]]),
  }),
  payments: z.object({
    enabled: z.boolean(),
    keyId: z.string().trim().max(60).regex(/^(rzp_(test|live)_[0-9A-Za-z]+)?$/, "A Razorpay Key Id starts with rzp_test_ or rzp_live_."),
    keySecret: secretInput,
    webhookSecret: secretInput,
  }),
});

/**
 * Applies the admin's changes: a blank secret keeps the saved one. Returns the stored value and an audit-safe
 * summary (which secrets changed, never the secrets themselves).
 */
export async function buildIntegrations(input: z.infer<typeof IntegrationsInput>) {
  const before = await readStored();
  const seal = (fresh: string | undefined, old: string | null) => (fresh ? encryptSecret(fresh) : old);
  const next: Stored = {
    otp: { enabled: input.otp.enabled, customerKey: input.otp.customerKey, phoneFormat: input.otp.phoneFormat, apiKey: seal(input.otp.apiKey, before.otp.apiKey) },
    payments: {
      enabled: input.payments.enabled, keyId: input.payments.keyId,
      keySecret: seal(input.payments.keySecret, before.payments.keySecret),
      webhookSecret: seal(input.payments.webhookSecret, before.payments.webhookSecret),
    },
  };
  if (next.otp.enabled && (!next.otp.customerKey || !next.otp.apiKey)) throw badRequest("Add the miniOrange Customer Key and API Key before switching OTP on.");
  if (next.payments.enabled && (!next.payments.keyId || !next.payments.keySecret || !next.payments.webhookSecret)) {
    throw badRequest("Add the Razorpay Key Id, Key Secret and Webhook Secret before switching payments on.");
  }
  const summary = (s: Stored, changed?: Record<string, boolean>) => ({
    otp: { enabled: s.otp.enabled, customerKey: s.otp.customerKey, phoneFormat: s.otp.phoneFormat, apiKey: s.otp.apiKey ? (changed?.otpKey ? "changed" : "saved") : "none" },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId,
      keySecret: s.payments.keySecret ? (changed?.keySecret ? "changed" : "saved") : "none",
      webhookSecret: s.payments.webhookSecret ? (changed?.webhook ? "changed" : "saved") : "none",
    },
  });
  return {
    value: next,
    auditBefore: summary(before),
    auditAfter: summary(next, { otpKey: !!input.otp.apiKey, keySecret: !!input.payments.keySecret, webhook: !!input.payments.webhookSecret }),
  };
}

/* ---------- Provider clients (used by the admin tests now, and by the shop's OTP and checkout next) ---------- */

/** Decrypted miniOrange settings, or null when OTP is not set up. `requireEnabled: false` lets an admin test before switching on. */
export async function getOtpConfig({ requireEnabled = true } = {}) {
  const { otp } = await readStored();
  if ((requireEnabled && !otp.enabled) || !otp.customerKey || !otp.apiKey) return null;
  return { customerKey: otp.customerKey, apiKey: decryptSecret(otp.apiKey), phoneFormat: otp.phoneFormat };
}

export async function getPaymentConfig({ requireEnabled = true } = {}) {
  const { payments: p } = await readStored();
  if ((requireEnabled && !p.enabled) || !p.keyId || !p.keySecret) return null;
  return { keyId: p.keyId, keySecret: decryptSecret(p.keySecret), webhookSecret: p.webhookSecret ? decryptSecret(p.webhookSecret) : null };
}

const MO_BASE = "https://login.xecurify.com/moas/api/auth";

/** miniOrange REST call: headers Customer-Key, Timestamp (ms) and Authorization = sha512(customerKey + timestamp + apiKey). */
async function miniOrange(path: "challenge" | "validate", cfg: { customerKey: string; apiKey: string }, body: object) {
  const ts = String(Date.now());
  const res = await fetch(`${MO_BASE}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "Customer-Key": cfg.customerKey, Timestamp: ts,
      Authorization: createHash("sha512").update(cfg.customerKey + ts + cfg.apiKey).digest("hex"),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json: { status?: string; message?: string; txId?: string } = {};
  try { json = JSON.parse(text); } catch { /* not JSON: reported below */ }
  return { httpStatus: res.status, status: json.status ?? null, message: json.message ?? text.slice(0, 200), txId: json.txId ?? null };
}

export function formatPhone(mobile: string, f: PhoneFormat) {
  return f === "plus91" ? `+91${mobile}` : f === "cc91" ? `91${mobile}` : mobile;
}

/** Sends an SMS OTP. Returns the miniOrange transaction id to validate against. */
export async function sendOtp(cfg: NonNullable<Awaited<ReturnType<typeof getOtpConfig>>>, mobile: string) {
  const r = await miniOrange("challenge", cfg, { customerKey: cfg.customerKey, phone: formatPhone(mobile, cfg.phoneFormat), authType: "SMS" });
  return { ok: r.status === "SUCCESS" && !!r.txId, txId: r.txId, message: r.message, httpStatus: r.httpStatus };
}

export async function checkOtp(cfg: { customerKey: string; apiKey: string }, txId: string, code: string) {
  const r = await miniOrange("validate", cfg, { txId, token: code });
  return { ok: r.status === "SUCCESS", message: r.message, httpStatus: r.httpStatus };
}

/** Read-only Razorpay call that only succeeds with a valid Key Id + Secret pair. */
export async function checkRazorpayKeys(cfg: { keyId: string; keySecret: string }) {
  const res = await fetch("https://api.razorpay.com/v1/orders?count=1", {
    headers: { Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true as const };
  const body = await res.json().catch(() => null) as { error?: { description?: string } } | null;
  return { ok: false as const, httpStatus: res.status, message: body?.error?.description ?? `Razorpay answered ${res.status}` };
}
