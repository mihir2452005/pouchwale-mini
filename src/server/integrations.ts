import "server-only";
import { createHash } from "node:crypto";
import { createTransport } from "nodemailer";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { FAST2SMS_METHODS, checkFast2sms, fast2smsMissing, sendFast2sms, type Fast2smsSettings } from "./fast2sms";
import { decryptSecret, encryptSecret, hasSettingsSecret, isPlainStored, lastFour, openStored, sealStored } from "./secrets";

/**
 * Payment (Razorpay), phone OTP (Fast2SMS or miniOrange) and team email (Google Workspace or Resend) settings, entered in Admin → Payments, OTP & email.
 * Stored in `settings` under "integrations"; every secret is encrypted (see secrets.ts) and never sent back to the browser.
 */

/** What goes in front of the 10-digit mobile when it is sent to miniOrange, typed by the admin: "+91", "91" or "" (nothing). */
const PHONE_PREFIX = /^\+?\d{0,4}$/;
/** settings saved before the prefix was a typed field stored a format name */
const OLD_FORMATS: Record<string, string> = { plus91: "+91", cc91: "91", plain: "" };

export type OtpProvider = "fast2sms" | "miniorange";

type Stored = {
  /** customerKey, apiKey and phonePrefix are miniOrange's; fast2sms has its own key */
  otp: {
    enabled: boolean; provider: OtpProvider; customerKey: string; apiKey: string | null; phonePrefix: string;
    fast2sms: Fast2smsSettings & { apiKey: string | null };
  };
  payments: { enabled: boolean; keyId: string; keySecret: string | null; webhookSecret: string | null };
  /**
   * Emails to the team, sent from a Google Workspace mailbox (app password) or with Resend (API key).
   * `notify` says which events send one; artwork emails existed first, so a missing value means on.
   */
  email: {
    enabled: boolean; provider: MailProvider; apiKey: string | null; appPassword: string | null; from: string; to: string;
    notify: Record<MailEvent, boolean>;
    /** who gets each kind of team email ("a@x.com, b@x.com"); a kind left out goes to `to` */
    routes: Partial<Record<TeamEvent, string>>;
  };
};

export const MAIL_EVENTS = ["orders", "sampleKit", "callback", "artwork", "customerOrder"] as const;
export type MailEvent = (typeof MAIL_EVENTS)[number];
/** The team emails (customerOrder goes to the customer, not the team). */
export const TEAM_EVENTS = ["orders", "sampleKit", "callback", "artwork"] as const;
export type TeamEvent = (typeof TEAM_EVENTS)[number];
const addressesOf = (list: string | undefined) => (list ?? "").split(",").map(a => a.trim()).filter(Boolean);
export type MailProvider = "google" | "resend";

const EMPTY: Stored = {
  otp: {
    enabled: false, provider: "fast2sms", customerKey: "", apiKey: null, phonePrefix: "+91",
    fast2sms: { method: "quick", apiKey: null, otpId: "", senderId: "", messageId: "", variables: "" },
  },
  payments: { enabled: false, keyId: "", keySecret: null, webhookSecret: null },
  email: { enabled: false, provider: "resend", apiKey: null, appPassword: null, from: "", to: "", notify: { orders: true, sampleKit: true, callback: true, artwork: true, customerOrder: true }, routes: {} },
};

/**
 * The saved settings, kept for 30 seconds on each server: every OTP, order and payment needs them, often two or three
 * times. Saving in the admin clears this server's copy at once; another instance catches up within 30 seconds.
 */
const STORED_TTL_MS = 30_000;
const g = globalThis as unknown as { __pwmIntegrations?: { at: number; value: Promise<Stored> } };

export const forgetIntegrations = () => { g.__pwmIntegrations = undefined; };

function readStored({ fresh = false } = {}): Promise<Stored> {
  const hit = g.__pwmIntegrations;
  if (!fresh && hit && Date.now() - hit.at < STORED_TTL_MS) return hit.value;
  const value = readStoredNow();
  g.__pwmIntegrations = { at: Date.now(), value };
  value.catch(() => { if (g.__pwmIntegrations?.value === value) g.__pwmIntegrations = undefined; }); // a failed read is not kept
  return value;
}

async function readStoredNow(): Promise<Stored> {
  if (!hasDatabase()) return EMPTY; // the live site: demo OTP and demo checkout
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings)
    .where(eq(schema.settings.key, "integrations")).limit(1);
  const v = (row?.value ?? {}) as { otp?: Partial<Stored["otp"]> & { phoneFormat?: string }; payments?: Partial<Stored["payments"]>; email?: Partial<Stored["email"]> };
  const { phoneFormat, ...otp } = v.otp ?? {};
  const phonePrefix = otp.phonePrefix ?? (phoneFormat !== undefined ? OLD_FORMATS[phoneFormat] : undefined) ?? EMPTY.otp.phonePrefix;
  // the miniOrange Customer Key is stored encrypted too; one saved before that is sealed in place now
  if (isPlainStored(otp.customerKey)) {
    await getDb().execute(sql`update settings set value = jsonb_set(value, '{otp,customerKey}', to_jsonb(${sealStored(otp.customerKey!)}::text)) where key = 'integrations'`)
      .catch(err => log("warn", "could not encrypt the saved customer key", { err: String(err) }));
  }
  // settings saved before Fast2SMS was added have no provider: they are miniOrange's if its key is there
  const provider = otp.provider ?? (otp.apiKey ? "miniorange" : EMPTY.otp.provider);
  return { otp: { ...EMPTY.otp, ...otp, provider, customerKey: openStored(otp.customerKey), phonePrefix, fast2sms: { ...EMPTY.otp.fast2sms, ...otp.fast2sms } }, payments: { ...EMPTY.payments, ...v.payments }, email: { ...EMPTY.email, ...v.email, notify: { ...EMPTY.email.notify, ...v.email?.notify }, routes: { ...v.email?.routes } } };
}

/** Last 4 characters only, so an admin can tell which key is saved. */
const hint = (sealed: string | null) => {
  if (!sealed) return null;
  try { return `••••${decryptSecret(sealed).slice(-4)}`; } catch { return "saved, but unreadable: enter it again"; }
};

export const keyMode = (keyId: string): "live" | "test" | null => (keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null);

/** What the admin screen shows: switches and key ids, secrets only as "••••abcd". */
export async function getIntegrationsView() {
  const s = await readStored({ fresh: true }); // the admin screen always shows what is saved
  return {
    secretReady: hasSettingsSecret(),
    otp: {
      enabled: s.otp.enabled, provider: s.otp.provider, customerKey: s.otp.customerKey, phonePrefix: s.otp.phonePrefix, apiKey: hint(s.otp.apiKey),
      fast2sms: { ...s.otp.fast2sms, apiKey: hint(s.otp.fast2sms.apiKey) },
    },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId, mode: keyMode(s.payments.keyId),
      keySecret: hint(s.payments.keySecret), webhookSecret: hint(s.payments.webhookSecret),
    },
    email: {
      enabled: s.email.enabled, provider: s.email.provider, from: s.email.from, to: s.email.to, notify: s.email.notify,
      routes: Object.fromEntries(TEAM_EVENTS.map(k => [k, s.email.routes[k] ?? ""])) as Record<TeamEvent, string>,
      apiKey: hint(s.email.apiKey), appPassword: hint(s.email.appPassword),
    },
  };
}
export type IntegrationsView = Awaited<ReturnType<typeof getIntegrationsView>>;

const secretInput = z.string().trim().max(200).optional(); // empty = keep the saved one
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
/** "a@x.com, b@x.com", or blank */
const addressList = (error: string) => z.string().trim().max(500).refine(v => v === "" || v.split(",").every(a => EMAIL_RE.test(a.trim())), error);
export const IntegrationsInput = z.object({
  otp: z.object({
    enabled: z.boolean(),
    customerKey: z.string().trim().max(100).regex(/^[0-9A-Za-z_-]*$/, "The miniOrange Customer Key has only letters and numbers."),
    apiKey: secretInput,
    phonePrefix: z.string().trim().regex(PHONE_PREFIX, "The prefix is digits only, with an optional + in front: +91, 91, or leave it empty."),
    provider: z.enum(["fast2sms", "miniorange"]),
    fast2sms: z.object({
      method: z.enum(FAST2SMS_METHODS),
      apiKey: secretInput.refine(v => !v || /^[\x21-\x7e]+$/.test(v), "The Fast2SMS API key has no spaces in it. Copy it again."),
      otpId: z.string().trim().max(60).regex(/^[0-9A-Za-z_-]*$/, "The OTP Template ID has only letters and numbers."),
      senderId: z.string().trim().max(6).regex(/^([0-9A-Za-z]{3,6})?$/, "The DLT Sender ID is 3 to 6 letters or numbers."),
      messageId: z.string().trim().max(30).regex(/^\d*$/, "The DLT Message ID is a number."),
      variables: z.string().trim().max(200).refine(v => v === "" || v.includes("{otp}"), "The template values must contain {otp}, where the code goes."),
    }),
  }),
  payments: z.object({
    enabled: z.boolean(),
    keyId: z.string().trim().max(60).regex(/^(rzp_(test|live)_[0-9A-Za-z]+)?$/, "A Razorpay Key Id starts with rzp_test_ or rzp_live_."),
    keySecret: secretInput,
    webhookSecret: secretInput,
  }),
  email: z.object({
    enabled: z.boolean(),
    provider: z.enum(["google", "resend"]),
    apiKey: secretInput,
    // Google shows the app password as "abcd efgh ijkl mnop": the spaces are not part of it
    appPassword: secretInput.transform(v => v?.replace(/\s+/g, "")),
    // customerOrder: the order confirmation email to the customer (not the team)
    notify: z.object({ orders: z.boolean(), sampleKit: z.boolean(), callback: z.boolean(), artwork: z.boolean(), customerOrder: z.boolean().default(true) }),
    // "Pouchwale Mini <orders@yourdomain.com>" or a bare address
    from: z.string().trim().max(200).refine(v => v === "" || EMAIL_RE.test(v.replace(/^.*<([^>]+)>\s*$/, "$1")), "Enter the sender as an email address, e.g. Pouchwale Mini <orders@yourdomain.com>."),
    to: addressList("Enter the team's email addresses, separated by commas."),
    // who gets each kind (blank: the team addresses above)
    routes: z.object({
      orders: addressList("New orders: enter email addresses, separated by commas.").default(""),
      sampleKit: addressList("Sample kits: enter email addresses, separated by commas.").default(""),
      callback: addressList("Call backs: enter email addresses, separated by commas.").default(""),
      artwork: addressList("Artwork: enter email addresses, separated by commas.").default(""),
    }).default({ orders: "", sampleKit: "", callback: "", artwork: "" }),
  }),
});

/**
 * Applies the admin's changes: a blank secret keeps the saved one. Returns the stored value and an audit-safe
 * summary (which secrets changed, never the secrets themselves).
 */
export async function buildIntegrations(input: z.infer<typeof IntegrationsInput>) {
  const before = await readStored({ fresh: true });
  const seal = (fresh: string | undefined, old: string | null) => (fresh ? encryptSecret(fresh) : old);
  const next: Stored = {
    otp: {
      enabled: input.otp.enabled, provider: input.otp.provider,
      customerKey: input.otp.customerKey, phonePrefix: input.otp.phonePrefix, apiKey: seal(input.otp.apiKey, before.otp.apiKey),
      fast2sms: { ...input.otp.fast2sms, apiKey: seal(input.otp.fast2sms.apiKey, before.otp.fast2sms.apiKey) },
    },
    payments: {
      enabled: input.payments.enabled, keyId: input.payments.keyId,
      keySecret: seal(input.payments.keySecret, before.payments.keySecret),
      webhookSecret: seal(input.payments.webhookSecret, before.payments.webhookSecret),
    },
    email: {
      enabled: input.email.enabled, provider: input.email.provider, from: input.email.from, to: input.email.to, notify: input.email.notify,
      routes: Object.fromEntries(TEAM_EVENTS.filter(k => input.email.routes[k]).map(k => [k, addressesOf(input.email.routes[k]).join(", ")])),
      apiKey: seal(input.email.apiKey, before.email.apiKey), appPassword: seal(input.email.appPassword, before.email.appPassword),
    },
  };
  if (next.otp.enabled && next.otp.provider === "fast2sms") {
    if (!next.otp.fast2sms.apiKey) throw badRequest("Add the Fast2SMS API key before switching OTP on.");
    const missing = fast2smsMissing(next.otp.fast2sms);
    if (missing) throw badRequest(missing);
  }
  if (next.otp.enabled && next.otp.provider === "miniorange" && (!next.otp.customerKey || !next.otp.apiKey)) throw badRequest("Add the miniOrange Customer Key and API Key before switching OTP on.");
  if (next.payments.enabled && (!next.payments.keyId || !next.payments.keySecret || !next.payments.webhookSecret)) {
    throw badRequest("Add the Razorpay Key Id, Key Secret and Webhook Secret before switching payments on.");
  }
  if (next.email.enabled) {
    if (next.email.provider === "google" && !next.email.appPassword) throw badRequest("Add the Google app password before switching emails on.");
    if (next.email.provider === "resend" && !next.email.apiKey) throw badRequest("Add the Resend API key before switching emails on.");
    if (!next.email.from || !next.email.to) throw badRequest("Add the sender and the team's email addresses before switching emails on.");
  }
  const summary = (s: Stored, changed?: Record<string, boolean>) => ({
    otp: {
      enabled: s.otp.enabled, provider: s.otp.provider, customerKey: lastFour(s.otp.customerKey), phonePrefix: s.otp.phonePrefix, apiKey: s.otp.apiKey ? (changed?.otpKey ? "changed" : "saved") : "none",
      fast2sms: { ...s.otp.fast2sms, apiKey: s.otp.fast2sms.apiKey ? (changed?.fast2smsKey ? "changed" : "saved") : "none" },
    },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId,
      keySecret: s.payments.keySecret ? (changed?.keySecret ? "changed" : "saved") : "none",
      webhookSecret: s.payments.webhookSecret ? (changed?.webhook ? "changed" : "saved") : "none",
    },
    email: {
      enabled: s.email.enabled, provider: s.email.provider, from: s.email.from, to: s.email.to, notify: s.email.notify, routes: s.email.routes,
      apiKey: s.email.apiKey ? (changed?.emailKey ? "changed" : "saved") : "none",
      appPassword: s.email.appPassword ? (changed?.appPassword ? "changed" : "saved") : "none",
    },
  });
  return {
    value: { ...next, otp: { ...next.otp, customerKey: sealStored(next.otp.customerKey) } },
    auditBefore: summary(before),
    auditAfter: summary(next, { otpKey: !!input.otp.apiKey, fast2smsKey: !!input.otp.fast2sms.apiKey, keySecret: !!input.payments.keySecret, webhook: !!input.payments.webhookSecret, emailKey: !!input.email.apiKey, appPassword: !!input.email.appPassword }),
  };
}

/* ---------- Provider clients (used by the admin tests now, and by the shop's OTP and checkout next) ---------- */

/** Decrypted settings of the chosen OTP provider, or null when OTP is not set up. `requireEnabled: false` lets an admin test before switching on. */
export async function getOtpConfig({ requireEnabled = true } = {}) {
  const { otp } = await readStored();
  if (requireEnabled && !otp.enabled) return null;
  if (otp.provider === "fast2sms") {
    const f = otp.fast2sms;
    return f.apiKey && !fast2smsMissing(f) ? { provider: "fast2sms" as const, name: "Fast2SMS", ...f, apiKey: decryptSecret(f.apiKey) } : null;
  }
  if (!otp.customerKey || !otp.apiKey) return null;
  return { provider: "miniorange" as const, name: "miniOrange", customerKey: otp.customerKey, apiKey: decryptSecret(otp.apiKey), phonePrefix: otp.phonePrefix };
}

export async function getPaymentConfig({ requireEnabled = true } = {}) {
  const { payments: p } = await readStored();
  if ((requireEnabled && !p.enabled) || !p.keyId || !p.keySecret) return null;
  return { keyId: p.keyId, keySecret: decryptSecret(p.keySecret), webhookSecret: p.webhookSecret ? decryptSecret(p.webhookSecret) : null };
}

/** The bare address in "Pouchwale Mini <orders@pouchwale.com>" (or the value itself when it is just an address). */
const addressOf = (from: string) => from.replace(/^.*<([^>]+)>\s*$/, "$1").trim();

/**
 * Decrypted email settings, or null when team emails are not set up. With `event`, also null when the admin switched
 * that kind of email off.
 */
export async function getEmailConfig({ requireEnabled = true, event }: { requireEnabled?: boolean; event?: MailEvent } = {}) {
  const { email: e } = await readStored();
  if ((requireEnabled && !e.enabled) || (event && !e.notify[event]) || !e.from || !e.to) return null;
  const secret = e.provider === "google" ? e.appPassword : e.apiKey;
  if (!secret) return null;
  // the people chosen for this kind of email, else the team addresses
  const routed = event && event !== "customerOrder" ? addressesOf(e.routes[event]) : [];
  return {
    provider: e.provider, secret: decryptSecret(secret), from: e.from, to: routed.length ? routed : addressesOf(e.to),
    /** every address any team email can go to (the test email reaches them all) */
    everyone: [...new Set([...addressesOf(e.to), ...TEAM_EVENTS.flatMap(k => addressesOf(e.routes[k]))])],
  };
}

type MailResult = { ok: true } | { ok: false; httpStatus?: number; message: string };

/** Sends one plain-text email to the team (or to `mail.to`, e.g. a customer), from the Google Workspace mailbox or with Resend. */
export async function sendEmail(cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>, mail: { subject: string; text: string; replyTo?: string; to?: string[] }): Promise<MailResult> {
  if (mail.to) cfg = { ...cfg, to: mail.to };
  if (cfg.provider === "google") return sendWithGoogle(cfg, mail);
  // https://resend.com/docs/api-reference/emails/send-email
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: cfg.from, to: cfg.to, subject: mail.subject, text: mail.text, ...(mail.replyTo && { reply_to: mail.replyTo }) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => null) as { message?: string } | null;
  return { ok: false, httpStatus: res.status, message: body?.message ?? `Resend answered ${res.status}` };
}

/** Google Workspace / Gmail over SMTP (smtp.gmail.com, TLS), signed in as the sender's mailbox with an app password. */
async function sendWithGoogle(cfg: { secret: string; from: string; to: string[] }, mail: { subject: string; text: string; replyTo?: string }): Promise<MailResult> {
  const transport = createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: addressOf(cfg.from), pass: cfg.secret },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from: cfg.from, to: cfg.to, subject: mail.subject, text: mail.text, replyTo: mail.replyTo });
    return { ok: true };
  } catch (err) {
    const e = err as { code?: string; responseCode?: number; message?: string };
    if (e.code === "EAUTH") {
      return { ok: false, httpStatus: e.responseCode, message: "Google refused the sign-in. Check that the sender is the Google mailbox the app password was made for, and that the app password is right." };
    }
    return { ok: false, httpStatus: e.responseCode, message: `Google did not take the email: ${String(e.message ?? err).slice(0, 200)}` };
  } finally {
    transport.close();
  }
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

type OtpConfig = NonNullable<Awaited<ReturnType<typeof getOtpConfig>>>;

/** Sends an SMS OTP. Returns the transaction to check the code against. */
export async function sendOtp(cfg: OtpConfig, mobile: string) {
  if (cfg.provider === "fast2sms") return sendFast2sms(cfg, mobile);
  const r = await miniOrange("challenge", cfg, { customerKey: cfg.customerKey, phone: formatPhone(mobile, cfg.phonePrefix), authType: "SMS" });
  return { ok: r.status === "SUCCESS" && !!r.txId, txId: r.txId, message: r.message, httpStatus: r.httpStatus };
}

export async function checkOtp(cfg: OtpConfig, txId: string, code: string) {
  if (cfg.provider === "fast2sms") return checkFast2sms(txId, code);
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
