import "server-only";
import { OLD_WORDINGS, TEAM_EMAILS, TEAM_EVENTS, WORDED, signed, wordingProblem, type TeamEvent, type TeamPerson, type Worded, type Wording } from "@/lib/team-emails";
import type { Content } from "@/content/registry";
import { CUSTOMER_EMAILS, EMAIL_KEYS, customerWordingProblem, type CustomerEmail, type EmailKey } from "@/lib/customer-emails";
import { MAX_BADGE, MAX_LINE, PICTURE_CHOICES } from "@/lib/email-picture";
import { olderWording, upgradeWording } from "./email-wording";
import { getContent } from "./site";
import { createHash } from "node:crypto";
import { createTransport } from "nodemailer";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { OTHERS_KEPT, Was, keepOthers, mergeForm, oneAtATime } from "./merge";
import type { Tx } from "./store";
import { FAST2SMS_METHODS, checkFast2sms, fast2smsMissing, sendFast2sms, type Fast2smsSettings } from "./fast2sms";
import { checkMsg91, sendMsg91 } from "./msg91";
import { checkTwofactor, sendTwofactor } from "./twofactor";
import { decryptSecret, encryptSecret, hasSettingsSecret, isPlainStored, lastFour, openStored, sealStored } from "./secrets";

/**
 * Payment (Razorpay), phone OTP (2Factor, MSG91, Fast2SMS or miniOrange) and team email (SMTP, Google Workspace or Resend) settings, entered in Admin → Payments, OTP & email.
 * Stored in `settings` under "integrations"; every secret is encrypted (see secrets.ts) and never sent back to the browser.
 */

/** What goes in front of the 10-digit mobile when it is sent to miniOrange, typed by the admin: "+91", "91" or "" (nothing). */
const PHONE_PREFIX = /^\+?\d{0,4}$/;
/** settings saved before the prefix was a typed field stored a format name */
const OLD_FORMATS: Record<string, string> = { plus91: "+91", cc91: "91", plain: "" };

export const OTP_PROVIDERS = ["twofactor", "msg91", "fast2sms", "miniorange"] as const;
export type OtpProvider = (typeof OTP_PROVIDERS)[number];

type Stored = {
  /** customerKey, apiKey and phonePrefix are miniOrange's; the others have their own */
  otp: {
    enabled: boolean; provider: OtpProvider; customerKey: string; apiKey: string | null; phonePrefix: string;
    fast2sms: Fast2smsSettings & { apiKey: string | null };
    msg91: { widgetId: string; authKey: string | null };
    twofactor: { apiKey: string | null; template: string };
  };
  payments: { enabled: boolean; keyId: string; keySecret: string | null; webhookSecret: string | null };
  /**
   * Emails to the team, sent over SMTP (any mail server), from a Google Workspace mailbox (app password) or with
   * Resend (API key). With `backup`, an email SMTP or Google can't send goes out with Resend instead.
   * `notify` says which events send one; artwork emails existed first, so a missing value means on.
   */
  email: {
    enabled: boolean; provider: MailProvider; apiKey: string | null; appPassword: string | null; from: string; to: string;
    smtpHost: string; smtpPort: number; smtpUser: string; smtpPassword: string | null;
    backup: boolean;
    /** the sender Resend uses as the backup; blank = `from` */
    backupFrom: string;
    notify: Record<MailEvent, boolean>;
    /** who gets each kind of team email ("a@x.com, b@x.com"); a kind left out goes to `to` */
    routes: Partial<Record<TeamEvent, string>>;
    /** Admin → Team emails: the people and their ticks. `to`, `routes` and `notify` are made from it when it is saved. */
    people?: TeamPerson[];
    wording?: Partial<Record<Worded, Wording>>;
    /** Admin → Customer emails: which order updates are emailed to the customer, and what they say */
    customer?: Partial<Record<EmailKey, CustomerEmail>>;
  };
};

export const MAIL_EVENTS = ["orders", "sampleKit", "artwork", "payments", "design", "po", "production", "dispatch", "invoices", "customerOrder", "customerKit"] as const;
export type MailEvent = (typeof MAIL_EVENTS)[number];
/** The team emails in the log on the order (`customer_messages.channel`). */
export const TEAM_CHANNEL = "team";
const addressesOf = (list: string | undefined) => (list ?? "").split(",").map(a => a.trim()).filter(Boolean);
export type MailProvider = "smtp" | "google" | "resend";
/** 465 and 2465 start with TLS; the others must switch to it (STARTTLS) before the password is sent. */
export const SMTP_PORTS = [587, 465, 2525, 2587, 2465] as const;

const EMPTY: Stored = {
  otp: {
    enabled: false, provider: "fast2sms", customerKey: "", apiKey: null, phonePrefix: "+91",
    fast2sms: { method: "quick", apiKey: null, otpId: "", senderId: "", messageId: "", variables: "" },
    msg91: { widgetId: "", authKey: null },
    twofactor: { apiKey: null, template: "" },
  },
  payments: { enabled: false, keyId: "", keySecret: null, webhookSecret: null },
  email: { enabled: false, provider: "resend", apiKey: null, appPassword: null, from: "", to: "", smtpHost: "", smtpPort: 587, smtpUser: "", smtpPassword: null, backup: true, backupFrom: "", notify: { orders: true, sampleKit: true, artwork: true, /* nobody until someone is ticked for it */ payments: false, design: false, po: false, production: false, invoices: false, dispatch: true, customerOrder: true, customerKit: true }, routes: {} },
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
  return { otp: { ...EMPTY.otp, ...otp, provider, customerKey: openStored(otp.customerKey), phonePrefix, fast2sms: { ...EMPTY.otp.fast2sms, ...otp.fast2sms }, msg91: { ...EMPTY.otp.msg91, ...otp.msg91 }, twofactor: { ...EMPTY.otp.twofactor, ...otp.twofactor } }, payments: { ...EMPTY.payments, ...v.payments }, email: withDispatch({ ...EMPTY.email, ...v.email, notify: { ...EMPTY.email.notify, ...v.email?.notify }, routes: { ...v.email?.routes } }) };
}

/** The morning list came later: until Team emails is saved with it, it goes to whoever gets the new order emails. */
function withDispatch(e: Stored["email"]): Stored["email"] {
  if (e.routes.dispatch !== undefined) return e;
  return {
    ...e, notify: { ...e.notify, dispatch: e.notify.orders }, routes: { ...e.routes, ...(e.routes.orders !== undefined && { dispatch: e.routes.orders }) },
    people: e.people?.map(p => (p.gets.includes("orders") && !p.gets.includes("dispatch") ? { ...p, gets: [...p.gets, "dispatch"] } : p)),
  };
}

/** Last 4 characters only, so an admin can tell which key is saved. */
const hint = (sealed: string | null) => {
  if (!sealed) return null;
  try { return `••••${decryptSecret(sealed).slice(-4)}`; } catch { return "saved, but unreadable: enter it again"; }
};

export const keyMode = (keyId: string): "live" | "test" | null => (keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null);

/** What the admin screen shows: switches and key ids, secrets only as "••••abcd". */
export const getIntegrationsView = async () => viewOf(await readStored({ fresh: true })); // the admin screen always shows what is saved
function viewOf(s: Stored) {
  return {
    secretReady: hasSettingsSecret(),
    otp: {
      enabled: s.otp.enabled, provider: s.otp.provider, customerKey: s.otp.customerKey, phonePrefix: s.otp.phonePrefix, apiKey: hint(s.otp.apiKey),
      fast2sms: { ...s.otp.fast2sms, apiKey: hint(s.otp.fast2sms.apiKey) },
      msg91: { ...s.otp.msg91, authKey: hint(s.otp.msg91.authKey) },
      twofactor: { ...s.otp.twofactor, apiKey: hint(s.otp.twofactor.apiKey) },
    },
    payments: {
      enabled: s.payments.enabled, keyId: s.payments.keyId, mode: keyMode(s.payments.keyId),
      keySecret: hint(s.payments.keySecret), webhookSecret: hint(s.payments.webhookSecret),
    },
    email: {
      enabled: s.email.enabled, provider: s.email.provider, from: s.email.from,
      apiKey: hint(s.email.apiKey), appPassword: hint(s.email.appPassword),
      smtpHost: s.email.smtpHost, smtpPort: s.email.smtpPort, smtpUser: s.email.smtpUser, smtpPassword: hint(s.email.smtpPassword),
      backup: s.email.backup, backupFrom: s.email.backupFrom,
    },
  };
}
export type IntegrationsView = Awaited<ReturnType<typeof getIntegrationsView>>;

const secretInput = z.string().trim().max(200).optional(); // empty = keep the saved one
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
/** "Pouchwale Mini <orders@yourdomain.com>", a bare address, or blank */
const senderInput = (error: string) => z.string().trim().max(200).refine(v => v === "" || EMAIL_RE.test(v.replace(/^.*<([^>]+)>\s*$/, "$1")), error);
/** A public mail server's name: never an IP address or a name inside our own network. */
const SMTP_HOST_RE = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const PRIVATE_HOST_RE = /\.(local|localhost|internal|lan|home|arpa)$/;
export const IntegrationsInput = z.object({
  otp: z.object({
    enabled: z.boolean(),
    customerKey: z.string().trim().max(100).regex(/^[0-9A-Za-z_-]*$/, "The miniOrange Customer Key has only letters and numbers."),
    apiKey: secretInput,
    phonePrefix: z.string().trim().regex(PHONE_PREFIX, "The prefix is digits only, with an optional + in front: +91, 91, or leave it empty."),
    provider: z.enum(OTP_PROVIDERS),
    msg91: z.object({
      widgetId: z.string().trim().max(60).regex(/^[0-9A-Za-z]*$/, "The MSG91 Widget ID has only letters and numbers."),
      authKey: secretInput.refine(v => !v || /^[\x21-\x7e]+$/.test(v), "The MSG91 Auth Key has no spaces in it. Copy it again."),
    }),
    twofactor: z.object({
      apiKey: secretInput.refine(v => !v || /^[0-9A-Za-z-]+$/.test(v), "The 2Factor API key has only letters, numbers and dashes. Copy it again."),
      template: z.string().trim().max(60).regex(/^[0-9A-Za-z _-]*$/, "The 2Factor template name has only letters, numbers, spaces, - and _."),
    }),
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
    provider: z.enum(["smtp", "google", "resend"]),
    smtpHost: z.string().trim().toLowerCase().refine(v => v === "" || (SMTP_HOST_RE.test(v) && !PRIVATE_HOST_RE.test(v)), "Enter the SMTP server as a name, e.g. smtp.yourprovider.com.").default(""),
    smtpPort: z.coerce.number().refine(p => (SMTP_PORTS as readonly number[]).includes(p), `The SMTP port must be one of ${SMTP_PORTS.join(", ")}.`).default(587),
    smtpUser: z.string().trim().max(200).default(""),
    smtpPassword: secretInput,
    backup: z.boolean().default(true),
    backupFrom: senderInput("Enter the backup sender as an email address, e.g. Pouchwale Mini <orders@yourdomain.com>.").default(""),
    apiKey: secretInput,
    // Google shows the app password as "abcd efgh ijkl mnop": the spaces are not part of it
    appPassword: secretInput.transform(v => v?.replace(/\s+/g, "")),
    from: senderInput("Enter the sender as an email address, e.g. Pouchwale Mini <orders@yourdomain.com>."),
  }),
});

const SECRET_FIELDS = [
  "otp.apiKey", "otp.fast2sms.apiKey", "otp.msg91.authKey", "otp.twofactor.apiKey", "payments.keySecret", "payments.webhookSecret",
  "email.apiKey", "email.appPassword", "email.smtpPassword",
] as const;
const PART: Record<string, string> = { otp: "the phone OTP settings", payments: "the Razorpay settings", email: "the sending mailbox" };

/**
 * Applies the admin's changes over what someone else may have saved since the form was opened (`was`): a blank secret
 * keeps the saved one. Returns the stored value and an audit-safe summary (which secrets changed, never the secrets).
 */
export async function buildIntegrations(typed: z.infer<typeof IntegrationsInput>, was: unknown) {
  const before = await readStored({ fresh: true });
  const { value: input, others } = mergeForm(typed, was, viewOf(before), k => PART[k.split(".")[0]], SECRET_FIELDS);
  const seal = (fresh: string | undefined, old: string | null) => (fresh ? encryptSecret(fresh) : old);
  const next: Stored = {
    otp: {
      enabled: input.otp.enabled, provider: input.otp.provider,
      customerKey: input.otp.customerKey, phonePrefix: input.otp.phonePrefix, apiKey: seal(input.otp.apiKey, before.otp.apiKey),
      fast2sms: { ...input.otp.fast2sms, apiKey: seal(input.otp.fast2sms.apiKey, before.otp.fast2sms.apiKey) },
      msg91: { widgetId: input.otp.msg91.widgetId, authKey: seal(input.otp.msg91.authKey, before.otp.msg91.authKey) },
      twofactor: { apiKey: seal(input.otp.twofactor.apiKey, before.otp.twofactor.apiKey), template: input.otp.twofactor.template },
    },
    payments: {
      enabled: input.payments.enabled, keyId: input.payments.keyId,
      keySecret: seal(input.payments.keySecret, before.payments.keySecret),
      webhookSecret: seal(input.payments.webhookSecret, before.payments.webhookSecret),
    },
    email: {
      enabled: input.email.enabled, provider: input.email.provider, from: input.email.from,
      // who gets the team's emails is set in Admin → Team emails, and what customers get in Customer emails: kept as saved
      to: before.email.to, routes: before.email.routes, people: before.email.people, wording: before.email.wording, customer: before.email.customer,
      notify: before.email.notify,
      apiKey: seal(input.email.apiKey, before.email.apiKey), appPassword: seal(input.email.appPassword, before.email.appPassword),
      smtpHost: input.email.smtpHost, smtpPort: input.email.smtpPort, smtpUser: input.email.smtpUser,
      smtpPassword: seal(input.email.smtpPassword, before.email.smtpPassword),
      backup: input.email.backup, backupFrom: input.email.backupFrom,
    },
  };
  // the saved password only ever goes to the server it was entered for: a new server or user needs it typed again
  if (before.email.smtpPassword && !input.email.smtpPassword && (next.email.smtpHost !== before.email.smtpHost || next.email.smtpUser !== before.email.smtpUser)) {
    throw badRequest("You changed the SMTP server or username, so type the SMTP password again.");
  }
  if (next.otp.enabled && next.otp.provider === "twofactor" && !next.otp.twofactor.apiKey) throw badRequest("Add the 2Factor API key before switching OTP on.");
  if (next.otp.enabled && next.otp.provider === "msg91" && (!next.otp.msg91.widgetId || !next.otp.msg91.authKey)) throw badRequest("Add the MSG91 Widget ID and Auth Key before switching OTP on.");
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
    if (next.email.provider === "smtp" && (!next.email.smtpHost || !next.email.smtpUser || !next.email.smtpPassword)) throw badRequest("Add the SMTP server, username and password before switching emails on.");
    if (next.email.provider === "google" && !next.email.appPassword) throw badRequest("Add the Google app password before switching emails on.");
    if (next.email.provider === "resend" && !next.email.apiKey) throw badRequest("Add the Resend API key before switching emails on.");
    if (!next.email.from) throw badRequest("Add the sender before switching emails on.");
  }
  const summary = (s: Stored, changed?: Record<string, boolean>) => ({
    otp: {
      enabled: s.otp.enabled, provider: s.otp.provider, customerKey: lastFour(s.otp.customerKey), phonePrefix: s.otp.phonePrefix, apiKey: s.otp.apiKey ? (changed?.otpKey ? "changed" : "saved") : "none",
      fast2sms: { ...s.otp.fast2sms, apiKey: s.otp.fast2sms.apiKey ? (changed?.fast2smsKey ? "changed" : "saved") : "none" },
      msg91: { ...s.otp.msg91, authKey: s.otp.msg91.authKey ? (changed?.msg91Key ? "changed" : "saved") : "none" },
      twofactor: { ...s.otp.twofactor, apiKey: s.otp.twofactor.apiKey ? (changed?.twofactorKey ? "changed" : "saved") : "none" },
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
      smtpHost: s.email.smtpHost, smtpPort: s.email.smtpPort, smtpUser: s.email.smtpUser,
      smtpPassword: s.email.smtpPassword ? (changed?.smtpPassword ? "changed" : "saved") : "none",
      backup: s.email.backup, backupFrom: s.email.backupFrom,
    },
  });
  return {
    others,
    value: { ...next, otp: { ...next.otp, customerKey: sealStored(next.otp.customerKey) } },
    auditBefore: summary(before),
    auditAfter: summary(next, { otpKey: !!input.otp.apiKey, fast2smsKey: !!input.otp.fast2sms.apiKey, msg91Key: !!input.otp.msg91.authKey, twofactorKey: !!input.otp.twofactor.apiKey, keySecret: !!input.payments.keySecret, webhook: !!input.payments.webhookSecret, emailKey: !!input.email.apiKey, appPassword: !!input.email.appPassword, smtpPassword: !!input.email.smtpPassword }),
  };
}

/* ---------- Admin → Team emails: people, ticks and wording ---------- */

/** The people and their ticks. Settings saved before this screen existed are turned into the same list. */
function peopleOf(e: Stored["email"]): TeamPerson[] {
  // a tick for a kind of email there is no more (call-backs) is left out, or the list could not be saved again
  if (e.people) return e.people.map(p => ({ ...p, gets: p.gets.filter(k => TEAM_EVENTS.includes(k)) }));
  const by = new Map<string, TeamPerson>();
  const person = (email: string) => by.get(email.toLowerCase()) ?? by.set(email.toLowerCase(), { name: "", email, gets: [] }).get(email.toLowerCase())!;
  for (const a of addressesOf(e.to)) person(a);
  for (const k of TEAM_EVENTS) {
    const routed = addressesOf(e.routes[k]);
    for (const a of routed.length ? routed : addressesOf(e.to)) if (e.notify[k] && !person(a).gets.includes(k)) person(a).gets.push(k);
  }
  return [...by.values()];
}

const wordingOf = (e: Stored["email"]) => Object.fromEntries(WORDED.map(k => {
  const saved = e.wording?.[k], original = TEAM_EMAILS[k].wording;
  if (!saved) return [k, original];
  const old = OLD_WORDINGS[k];
  return [k, { subject: old?.subjects.includes(saved.subject) ? original.subject : saved.subject, text: old?.texts.includes(saved.text) ? original.text : saved.text }];
})) as Record<Worded, Wording>;

export async function getTeamEmails() {
  const { email: e } = await readStored({ fresh: true });
  return { people: peopleOf(e), wording: wordingOf(e), enabled: e.enabled, ready: !!e.from && sendersOf(e).length > 0 };
}

/** The wording an email is sent with. */
export const teamWording = async (kind: Worded) => wordingOf((await readStored()).email)[kind];

const WordingInput = z.object({ subject: z.string().trim().max(200), text: z.string().trim().max(5000) });
export const TeamEmailsInput = z.object({
  people: z.array(z.object({
    name: z.string().trim().max(60),
    email: z.string().trim().toLowerCase().max(200).refine(v => EMAIL_RE.test(v), "Enter a full email address for each person, e.g. name@pouchwale.com."),
    gets: z.array(z.enum(TEAM_EVENTS)).max(TEAM_EVENTS.length),
  })).max(20, "Add at most 20 people."),
  wording: z.object({ orders: WordingInput, artwork: WordingInput, design: WordingInput, po: WordingInput, payments: WordingInput }),
});

/** One field per person (by address) and per wording, so two admins can each add someone. */
const teamFields = (people: TeamPerson[], wording: Record<string, Wording>) => ({
  ...Object.fromEntries(people.map(p => [`person ${p.email.trim().toLowerCase()}`, { name: p.name.trim(), gets: TEAM_EVENTS.filter(k => p.gets.includes(k)) }])),
  ...Object.fromEntries(WORDED.map(k => [k, wording[k]])),
});
const TeamWas = z.object({
  people: z.array(z.object({ name: z.string(), email: z.string(), gets: z.array(z.string()) })), wording: z.record(z.string(), z.object({ subject: z.string(), text: z.string() })),
});

export const saveTeamEmails = (typed: z.infer<typeof TeamEmailsInput>, was: unknown, adminId: string) => oneAtATime("integrations", async tx => {
  const double = typed.people.find((p, i) => typed.people.findIndex(x => x.email === p.email) !== i);
  if (double) throw badRequest(`${double.email} is in the list twice. Keep one and tick everything they should get.`);
  const { email: e } = await readStored({ fresh: true });
  const old = TeamWas.parse(Was.parse(was)) as { people: TeamPerson[]; wording: Record<string, Wording> };
  const m = keepOthers(teamFields(typed.people, typed.wording), teamFields(old.people, old.wording), teamFields(peopleOf(e), wordingOf(e)),
    k => (k in TEAM_EMAILS ? `“${TEAM_EMAILS[k as Worded].label}”` : k.replace("person ", "")));
  // in the order of the form; people someone else added meanwhile come last
  const at = (email: string) => { const i = typed.people.findIndex(p => p.email === email); return i < 0 ? Infinity : i; };
  const { people, wording } = TeamEmailsInput.parse({
    people: Object.entries(m.value).filter(([k]) => k.startsWith("person ")).map(([k, p]) => ({ ...(p as object), email: k.slice(7) })).sort((a, b) => (at(a.email) === at(b.email) ? 0 : at(a.email) - at(b.email))),
    wording: Object.fromEntries(WORDED.map(k => [k, m.value[k]])),
  });
  for (const k of WORDED) {
    const problem = wordingProblem(k, wording[k]);
    if (problem) throw badRequest(`${TEAM_EMAILS[k].label}: ${problem}`);
  }
  const who = (k: TeamEvent) => people.filter(p => p.gets.includes(k)).map(p => p.email);
  const changes = {
    people, wording, to: people.map(p => p.email).join(", "),
    routes: Object.fromEntries(TEAM_EVENTS.map(k => [k, who(k).join(", ")])),
    notify: { ...e.notify, ...Object.fromEntries(TEAM_EVENTS.map(k => [k, who(k).length > 0])) },
  };
  await saveEmailFields(tx, changes, adminId);
  return { before: { people: peopleOf(e), wording: wordingOf(e) }, after: { people, wording }, ...(m.others && { note: OTHERS_KEPT }) };
}).finally(forgetIntegrations);

/* ---------- Admin → Customer emails: ticks and wording ---------- */

/**
 * What is saved, over what we wrote. A wording from before the moving pictures (it has none) is brought into the new
 * layout, and the first answers to an order and to a sample kit were worded in Website content until then.
 */
function customerOf(e: Stored["email"], content: Content) {
  const on: Partial<Record<EmailKey, boolean>> = { orderConfirmed: e.notify.customerOrder, kitRequested: e.notify.customerKit };
  return Object.fromEntries(EMAIL_KEYS.map(k => {
    const { on: ticked, wording } = CUSTOMER_EMAILS[k], saved = e.customer?.[k];
    // the approval PDF goes with the artwork approved email until an admin unticks it
    const own = saved?.picture ? saved : saved ? upgradeWording(k, saved) : k === "orderConfirmed" ? olderWording(k, content.orderEmail, content) : k === "kitRequested" ? olderWording(k, content.kitEmail, content) : {};
    return [k, { on: ticked, ...(k === "artworkApproved" && { pdf: true }), ...wording, ...own, ...(k in on && { on: on[k] }) }];
  })) as Record<EmailKey, CustomerEmail>;
}

export async function getCustomerEmails({ fresh = true } = {}) {
  const [{ email: e }, content] = await Promise.all([readStored({ fresh }), getContent()]);
  return { emails: customerOf(e, content), enabled: e.enabled, ready: !!e.from && sendersOf(e).length > 0 };
}

const oneOf = <T extends object>(choices: T) => z.enum(Object.keys(choices) as [keyof T & string, ...(keyof T & string)[]]);
const CustomerEmailInput = z.object({
  on: z.boolean(), pdf: z.boolean().optional(), subject: z.string().trim().max(200), text: z.string().trim().max(5000), button: z.string().trim().max(40),
  picture: z.object({
    line1: z.string().trim().max(MAX_LINE), line2: z.string().trim().max(MAX_LINE), badge: z.string().trim().max(MAX_BADGE),
    text: oneOf(PICTURE_CHOICES.text), tag: oneOf(PICTURE_CHOICES.tag), speed: oneOf(PICTURE_CHOICES.speed), pouch: oneOf(PICTURE_CHOICES.pouch), back: oneOf(PICTURE_CHOICES.back),
  }, { error: "This page is out of date. Copy what you typed, then reload the page." }),
});
export const CustomerEmailsInput = z.object({
  emails: z.object(Object.fromEntries(EMAIL_KEYS.map(k => [k, CustomerEmailInput]))) as unknown as z.ZodType<Record<EmailKey, CustomerEmail>>,
});

export const saveCustomerEmails = (typed: z.infer<typeof CustomerEmailsInput>, was: unknown, adminId: string) => oneAtATime("integrations", async tx => {
  const [{ email: e }, content] = await Promise.all([readStored({ fresh: true }), getContent()]), before = customerOf(e, content);
  const { value: { emails }, others } = mergeForm(typed, was, { emails: before }, k => `“${CUSTOMER_EMAILS[k.split(".")[1] as EmailKey].label}”`);
  for (const k of EMAIL_KEYS) {
    const problem = customerWordingProblem(k, emails[k]);
    if (problem) throw badRequest(`${CUSTOMER_EMAILS[k].label}: ${problem}`);
  }
  await saveEmailFields(tx, { customer: emails, notify: { ...e.notify, customerOrder: emails.orderConfirmed.on, customerKit: emails.kitRequested.on } }, adminId);
  return { before: { emails: before }, after: { emails }, ...(others && { note: OTHERS_KEPT }) };
}).finally(forgetIntegrations);

/** Changes only these email fields; the keys and passwords beside them are not touched. */
async function saveEmailFields(tx: Tx, changes: Partial<Stored["email"]>, adminId: string) {
  await tx.insert(schema.settings).values({ key: "integrations", value: { email: changes }, updatedBy: adminId })
    .onConflictDoUpdate({ target: schema.settings.key, set: {
      value: sql`${schema.settings.value} || jsonb_build_object('email', coalesce(${schema.settings.value} -> 'email', '{}'::jsonb) || ${JSON.stringify(changes)}::jsonb)`,
      updatedBy: adminId, updatedAt: new Date(),
    } });
}

/* ---------- Provider clients (used by the admin tests now, and by the shop's OTP and checkout next) ---------- */

/** Decrypted settings of the chosen OTP provider, or null when OTP is not set up. `requireEnabled: false` lets an admin test before switching on. */
export async function getOtpConfig({ requireEnabled = true } = {}) {
  const { otp } = await readStored();
  if (requireEnabled && !otp.enabled) return null;
  if (otp.provider === "twofactor") {
    const { apiKey, template } = otp.twofactor;
    return apiKey ? { provider: "twofactor" as const, name: "2Factor", apiKey: decryptSecret(apiKey), template } : null;
  }
  if (otp.provider === "msg91") {
    const { widgetId, authKey } = otp.msg91;
    return widgetId && authKey ? { provider: "msg91" as const, name: "MSG91", widgetId, authKey: decryptSecret(authKey) } : null;
  }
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
  return { enabled: p.enabled, keyId: p.keyId, keySecret: decryptSecret(p.keySecret), webhookSecret: p.webhookSecret ? decryptSecret(p.webhookSecret) : null };
}

/** The bare address in "Pouchwale Mini <orders@pouchwale.com>" (or the value itself when it is just an address). */
const addressOf = (from: string) => from.replace(/^.*<([^>]+)>\s*$/, "$1").trim();

type Sender =
  | { kind: "smtp"; name: string; host: string; port: number; user: string; secret: string; from: string }
  | { kind: "resend"; name: string; secret: string; from: string };

/** The ways to send, in the order they are tried: the chosen one, then Resend as the backup. One with no readable key is left out. */
function sendersOf(e: Stored["email"]): Sender[] {
  const resend = (from: string): Sender => ({ kind: "resend", name: "Resend", secret: openStored(e.apiKey ?? ""), from });
  if (e.provider === "resend") return [resend(e.from)].filter(s => s.secret);
  const main: Sender = e.provider === "google"
    ? { kind: "smtp", name: "Google", host: "smtp.gmail.com", port: 465, user: addressOf(e.from), secret: openStored(e.appPassword ?? ""), from: e.from }
    : { kind: "smtp", name: "SMTP", host: e.smtpHost, port: e.smtpPort, user: e.smtpUser, secret: openStored(e.smtpPassword ?? ""), from: e.from };
  return [...(main.secret && main.host && main.user ? [main] : []), ...(e.backup ? [resend(e.backupFrom || e.from)].filter(s => s.secret) : [])];
}

/**
 * Decrypted email settings, or null when team emails are not set up. With `event`, also null when the admin switched
 * that kind of email off.
 */
export async function getEmailConfig({ requireEnabled = true, event }: { requireEnabled?: boolean; event?: MailEvent } = {}) {
  const { email: e } = await readStored();
  if ((requireEnabled && !e.enabled) || (event && !e.notify[event]) || !e.from) return null;
  const senders = sendersOf(e);
  if (!senders.length) return null;
  // the people chosen for this kind of email, else the team addresses
  const teamEvent = event && event !== "customerOrder" && event !== "customerKit" ? event : null;
  const routed = teamEvent ? addressesOf(e.routes[teamEvent]) : [];
  const to = routed.length ? routed : addressesOf(e.to);
  if (teamEvent && !to.length) return null;
  return {
    senders, to,
    /** every address any team email can go to (the test email reaches them all) */
    everyone: [...new Set([...addressesOf(e.to), ...TEAM_EVENTS.flatMap(k => addressesOf(e.routes[k]))])],
  };
}

type MailResult = { ok: true } | { ok: false; httpStatus?: number; message: string };

type Mail = { subject: string; text: string; replyTo?: string; to?: string[]; /** the same email with pictures; `text` is for the apps that show none */ html?: string; attachments?: Attachment[] };

/** `cid`: a picture shown inside the email (`<img src="cid:…">`), not listed as a file. */
type Attachment = { filename: string; content: Buffer; cid?: string };

/** Attachments of one email, in all. Gmail takes 25 MB once encoded, which makes files about 37% bigger. */
export const ATTACH_MAX_BYTES = 17 * 1024 * 1024;

/**
 * Sends one email to the team (or to `mail.to`, e.g. a customer). When the main way fails, the backup
 * sends it instead; the failure is still logged, so a broken SMTP connection doesn't go unnoticed.
 */
export async function sendEmail(cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>, mail: Mail): Promise<MailResult> {
  const to = mail.to ?? cfg.to;
  const failed: Extract<MailResult, { ok: false }>[] = [];
  for (const sender of cfg.senders) {
    const r = await sendWith(sender, to, mail);
    if (r.ok) {
      if (failed.length) log("warn", "email sent with the backup, the main sender failed", { backup: sender.name, httpStatus: failed[0].httpStatus, message: failed[0].message });
      return r;
    }
    failed.push(r);
  }
  return { ok: false, httpStatus: failed.at(-1)?.httpStatus, message: failed.map(f => f.message).join(" · ") };
}

/** Larger files are left out of an email that is kept: they stay in the admin, and the database is small. */
const KEEP_MAX_BYTES = 3 * 1024 * 1024;

/** Keeps an email that did not go out, for the 5-minute timer to send again (src/server/mail-retry.ts). `messageId`: its line in customer_messages. */
export async function keepMail(messageId: string | null, to: string[], mail: Omit<Mail, "to">) {
  const { subject, text, html, replyTo } = mail;
  const files = mail.attachments ?? [];
  const small = files.reduce((n, a) => n + a.content.length, 0) <= KEEP_MAX_BYTES ? files : files.filter(a => a.cid);
  await getDb().insert(schema.mailOutbox).values({
    messageId, nextAt: sql`now() + interval '5 minutes'`,
    mail: { to, subject, text: small.length < files.length ? `${text}\n\n(The files were too large to send. They are on the order.)` : text, html, replyTo, attachments: small.map(a => ({ ...a, content: a.content.toString("base64") })) },
  }).catch(err => log("error", "a failed email could not be kept", { subject, err: String(err) }));
}

/** One try with one sender. Every email goes through here, so each one ends with the same name. Never throws. */
export async function sendWith(sender: Sender, to: string[], mail: Omit<Mail, "to">): Promise<MailResult> {
  mail = { ...mail, text: signed(mail.text) };
  if (sender.kind === "smtp") return sendWithSmtp(sender, to, mail);
  try {
    // https://resend.com/docs/api-reference/emails/send-email
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${sender.secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: sender.from, to, subject: mail.subject, text: mail.text, ...(mail.html && { html: mail.html }), ...(mail.replyTo && { reply_to: mail.replyTo }),
        ...(mail.attachments?.length && { attachments: mail.attachments.map(a => ({ filename: a.filename, content: a.content.toString("base64"), ...(a.cid && { content_id: a.cid }) })) }),
      }),
      signal: AbortSignal.timeout(mail.attachments?.length ? 60_000 : 10_000),
    });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => null) as { message?: string } | null;
    const why = body?.message ?? `it answered ${res.status}`;
    return {
      ok: false, httpStatus: res.status,
      message: res.status === 401 || res.status === 403 ? `Resend refused: ${why}. Check the API key, and that the sender's domain is verified in Resend.` : `Resend: ${why}`,
    };
  } catch (err) {
    return { ok: false, message: `Resend could not be reached: ${String((err as Error).message ?? err).slice(0, 200)}` };
  }
}

/** Any mail server over SMTP, always encrypted: TLS from the start on 465/2465, required STARTTLS on the other ports. */
async function sendWithSmtp(s: Extract<Sender, { kind: "smtp" }>, to: string[], mail: Omit<Mail, "to">): Promise<MailResult> {
  const secure = s.port === 465 || s.port === 2465;
  const transport = createTransport({
    host: s.host, port: s.port, secure, requireTLS: !secure,
    auth: { user: s.user, pass: s.secret },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: mail.attachments?.length ? 60_000 : 15_000,
  });
  try {
    const info = await transport.sendMail({ from: s.from, to, subject: mail.subject, text: mail.text, html: mail.html, replyTo: mail.replyTo, attachments: mail.attachments });
    if (info.rejected?.length) log("warn", "email: the mail server refused some addresses", { sender: s.name, refused: info.rejected.length, of: to.length });
    return { ok: true };
  } catch (err) {
    const e = err as { code?: string; responseCode?: number; message?: string };
    const why = String(e.message ?? err).slice(0, 200);
    if (e.code === "EAUTH") {
      return {
        ok: false, httpStatus: e.responseCode,
        message: s.name === "Google"
          ? "Google refused the sign-in. Check that the sender is the Google mailbox the app password was made for, and that the app password is right."
          : "The SMTP server refused the sign-in. Check the username and password.",
      };
    }
    if (e.responseCode === undefined && ["ETIMEDOUT", "ECONNECTION", "ESOCKET", "ECONNREFUSED", "EDNS"].includes(e.code ?? "")) {
      const blocked = s.port === 465 || s.port === 587;
      return {
        ok: false,
        message: `${s.name} could not connect to ${s.host} on port ${s.port} (${why}).${blocked ? " Render's free servers block ports 465 and 587: use port 2525 if your mail provider has it, or a paid Render plan." : ""}`,
      };
    }
    return { ok: false, httpStatus: e.responseCode, message: `${s.name} did not take the email: ${why}` };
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
  if (cfg.provider === "msg91") return sendMsg91(cfg, mobile);
  if (cfg.provider === "twofactor") return sendTwofactor(cfg, mobile);
  const r = await miniOrange("challenge", cfg, { customerKey: cfg.customerKey, phone: formatPhone(mobile, cfg.phonePrefix), authType: "SMS" });
  return { ok: r.status === "SUCCESS" && !!r.txId, txId: r.txId, message: r.message, httpStatus: r.httpStatus };
}

export async function checkOtp(cfg: OtpConfig, txId: string, code: string) {
  if (cfg.provider === "fast2sms") return checkFast2sms(txId, code);
  if (cfg.provider === "msg91") return checkMsg91(cfg, txId, code);
  if (cfg.provider === "twofactor") return checkTwofactor(cfg, txId, code);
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
