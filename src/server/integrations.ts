import "server-only";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest } from "./errors";
import { decryptSecret, encryptSecret, hasSettingsSecret } from "./secrets";

/**
 * Payment (Razorpay), phone OTP (miniOrange) and team email (Resend) settings, entered in Admin → Payments, OTP & email.
 * Stored in `settings` under "integrations"; every secret is encrypted (see secrets.ts) and never sent back to the browser.
 */

/** What goes in front of the 10-digit mobile when it is sent to miniOrange, typed by the admin: "+91", "91" or "" (nothing). */
const PHONE_PREFIX = /^\+?\d{0,4}$/;
/** settings saved before the prefix was a typed field stored a format name */
const OLD_FORMATS: Record<string, string> = { plus91: "+91", cc91: "91", plain: "" };

type Stored = {
  otp: { enabled: boolean; customerKey: string; apiKey: string | null; phonePrefix: string };
  payments: { enabled: boolean; keyId: string; keySecret: string | null; webhookSecret: string | null };
  /** emails to the team (new artwork) sent with Resend */
  email: { enabled: boolean; apiKey: string | null; from: string; to: string };
};

const EMPTY: Stored = {
  otp: { enabled: false, customerKey: "", apiKey: null, phonePrefix: "+91" },
  payments: { enabled: false, keyId: "", keySecret: null, webhookSecret: null },
  email: { enabled: false, apiKey: null, from: "", to: "" },
};

async function readStored(): Promise<Stored> {
  if (!hasDatabase()) return EMPTY; // the live site: demo OTP and demo checkout
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings)
    .where(eq(schema.settings.key, "integrations")).limit(1);
  const v = (row?.value ?? {}) as { otp?: Partial<Stored["otp"]> & { phoneFormat?: string }; payments?: Partial<Stored["payments"]>; email?: Partial<Stored["email"]> };
  const { phoneFormat, ...otp } = v.otp ?? {};
  const phonePrefix = otp.phonePrefix ?? (phoneFormat !== undefined ? OLD_FORMATS[phoneFormat] : undefined) ?? EMPTY.otp.phonePrefix;
  return { otp: { ...EMPTY.otp, ...otp, phonePrefix }, payments: { ...EMPTY.payments, ...v.payments }, email: { ...EMPTY.email, ...v.email } };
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
    otp: { enabled: s.otp.enabled, customerKey: s.otp.customerKey, phonePrefix: s.otp.phonePrefix, apiKey: hint(s.otp.apiKey) },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId, mode: keyMode(s.payments.keyId),
      keySecret: hint(s.payments.keySecret), webhookSecret: hint(s.payments.webhookSecret),
    },
    email: { enabled: s.email.enabled, from: s.email.from, to: s.email.to, apiKey: hint(s.email.apiKey) },
  };
}
export type IntegrationsView = Awaited<ReturnType<typeof getIntegrationsView>>;

const secretInput = z.string().trim().max(200).optional(); // empty = keep the saved one
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
export const IntegrationsInput = z.object({
  otp: z.object({
    enabled: z.boolean(),
    customerKey: z.string().trim().max(100).regex(/^[0-9A-Za-z_-]*$/, "The miniOrange Customer Key has only letters and numbers."),
    apiKey: secretInput,
    phonePrefix: z.string().trim().regex(PHONE_PREFIX, "The prefix is digits only, with an optional + in front: +91, 91, or leave it empty."),
  }),
  payments: z.object({
    enabled: z.boolean(),
    keyId: z.string().trim().max(60).regex(/^(rzp_(test|live)_[0-9A-Za-z]+)?$/, "A Razorpay Key Id starts with rzp_test_ or rzp_live_."),
    keySecret: secretInput,
    webhookSecret: secretInput,
  }),
  email: z.object({
    enabled: z.boolean(),
    apiKey: secretInput,
    // "Pouchwale Mini <orders@yourdomain.com>" or a bare address
    from: z.string().trim().max(200).refine(v => v === "" || EMAIL_RE.test(v.replace(/^.*<([^>]+)>\s*$/, "$1")), "Enter the sender as an email address, e.g. Pouchwale Mini <orders@yourdomain.com>."),
    to: z.string().trim().max(500).refine(v => v === "" || v.split(",").every(a => EMAIL_RE.test(a.trim())), "Enter the team's email addresses, separated by commas."),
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
    otp: { enabled: input.otp.enabled, customerKey: input.otp.customerKey, phonePrefix: input.otp.phonePrefix, apiKey: seal(input.otp.apiKey, before.otp.apiKey) },
    payments: {
      enabled: input.payments.enabled, keyId: input.payments.keyId,
      keySecret: seal(input.payments.keySecret, before.payments.keySecret),
      webhookSecret: seal(input.payments.webhookSecret, before.payments.webhookSecret),
    },
    email: { enabled: input.email.enabled, from: input.email.from, to: input.email.to, apiKey: seal(input.email.apiKey, before.email.apiKey) },
  };
  if (next.otp.enabled && (!next.otp.customerKey || !next.otp.apiKey)) throw badRequest("Add the miniOrange Customer Key and API Key before switching OTP on.");
  if (next.payments.enabled && (!next.payments.keyId || !next.payments.keySecret || !next.payments.webhookSecret)) {
    throw badRequest("Add the Razorpay Key Id, Key Secret and Webhook Secret before switching payments on.");
  }
  if (next.email.enabled && (!next.email.apiKey || !next.email.from || !next.email.to)) {
    throw badRequest("Add the Resend API key, the sender and the team's email before switching emails on.");
  }
  const summary = (s: Stored, changed?: Record<string, boolean>) => ({
    otp: { enabled: s.otp.enabled, customerKey: s.otp.customerKey, phonePrefix: s.otp.phonePrefix, apiKey: s.otp.apiKey ? (changed?.otpKey ? "changed" : "saved") : "none" },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId,
      keySecret: s.payments.keySecret ? (changed?.keySecret ? "changed" : "saved") : "none",
      webhookSecret: s.payments.webhookSecret ? (changed?.webhook ? "changed" : "saved") : "none",
    },
    email: { enabled: s.email.enabled, from: s.email.from, to: s.email.to, apiKey: s.email.apiKey ? (changed?.emailKey ? "changed" : "saved") : "none" },
  });
  return {
    value: next,
    auditBefore: summary(before),
    auditAfter: summary(next, { otpKey: !!input.otp.apiKey, keySecret: !!input.payments.keySecret, webhook: !!input.payments.webhookSecret, emailKey: !!input.email.apiKey }),
  };
}

/* ---------- Provider clients (used by the admin tests now, and by the shop's OTP and checkout next) ---------- */

/** Decrypted miniOrange settings, or null when OTP is not set up. `requireEnabled: false` lets an admin test before switching on. */
export async function getOtpConfig({ requireEnabled = true } = {}) {
  const { otp } = await readStored();
  if ((requireEnabled && !otp.enabled) || !otp.customerKey || !otp.apiKey) return null;
  return { customerKey: otp.customerKey, apiKey: decryptSecret(otp.apiKey), phonePrefix: otp.phonePrefix };
}

export async function getPaymentConfig({ requireEnabled = true } = {}) {
  const { payments: p } = await readStored();
  if ((requireEnabled && !p.enabled) || !p.keyId || !p.keySecret) return null;
  return { keyId: p.keyId, keySecret: decryptSecret(p.keySecret), webhookSecret: p.webhookSecret ? decryptSecret(p.webhookSecret) : null };
}

/** Decrypted Resend settings, or null when team emails are not set up. */
export async function getEmailConfig({ requireEnabled = true } = {}) {
  const { email: e } = await readStored();
  if ((requireEnabled && !e.enabled) || !e.apiKey || !e.from || !e.to) return null;
  return { apiKey: decryptSecret(e.apiKey), from: e.from, to: e.to.split(",").map(a => a.trim()).filter(Boolean) };
}

/** Sends one plain-text email with Resend (https://resend.com/docs/api-reference/emails/send-email). */
export async function sendEmail(cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>, mail: { subject: string; text: string }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.from, to: cfg.to, subject: mail.subject, text: mail.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true as const };
  const body = await res.json().catch(() => null) as { message?: string } | null;
  return { ok: false as const, httpStatus: res.status, message: body?.message ?? `Resend answered ${res.status}` };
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

export function formatPhone(mobile: string, prefix: string) {
  return `${prefix}${mobile}`;
}

/** Sends an SMS OTP. Returns the miniOrange transaction id to validate against. */
export async function sendOtp(cfg: NonNullable<Awaited<ReturnType<typeof getOtpConfig>>>, mobile: string) {
  const r = await miniOrange("challenge", cfg, { customerKey: cfg.customerKey, phone: formatPhone(mobile, cfg.phonePrefix), authType: "SMS" });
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
