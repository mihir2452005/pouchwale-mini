import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { InvoiceKind, Party } from "@/lib/invoice";
import { audit } from "./audit";
import type { Admin } from "./auth";
import { sha256 } from "./crypto";
import { getDb, schema } from "./db";
import { readEInvoice, type EInvoice } from "./e-invoice";
import { AppError, badRequest, log } from "./errors";
import { OTHERS_KEPT, mergeForm } from "./merge";
import { decryptSecret, encryptSecret, lastFour } from "./secrets";

/**
 * Registers invoices with the government's e-invoice system (IRP) by itself, so nobody has to upload them. The government
 * only accepts programs through a licensed provider (GSP): this is Sandbox.co.in, licensed as Quicko Infosoft Pvt. Ltd.
 * Docs: https://developer.sandbox.co.in/api-reference/gst/compliance
 *
 * Two logins: the API key of Sandbox.co.in (24 hours), then the API user the company made on einvoice1.gst.gov.in
 * (6 hours). Business errors come as HTTP 200 with `ErrorDetails`.
 */

const KEY = "gst_portal";
const BASE = "https://api.sandbox.co.in";

type Stored = { on: boolean; /** the three secrets are encrypted */ apiKey: string; apiSecret: string; username: string; password: string };
const EMPTY: Stored = { on: false, apiKey: "", apiSecret: "", username: "", password: "" };
export type Portal = Omit<Stored, "on">;

/** No usable answer: the document may or may not be registered. Asking again is safe, the government never registers one twice. */
export class NoAnswer extends Error {}

async function stored(): Promise<Stored> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).limit(1);
  return { ...EMPTY, ...(row?.value as Partial<Stored> | undefined) };
}
const opened = (s: Stored): Portal => ({ apiKey: decryptSecret(s.apiKey), apiSecret: decryptSecret(s.apiSecret), username: s.username, password: decryptSecret(s.password) });

export const portalOn = async () => (await stored()).on;
/** The saved login, or null when automatic registration is off. */
export async function getPortal(): Promise<Portal | null> {
  const s = await stored();
  return s.on ? opened(s) : null;
}

/* ---------- Admin → Invoice setup ---------- */

export async function portalView() {
  const s = await stored();
  const hint = (sealed: string) => { try { return sealed ? lastFour(decryptSecret(sealed)) : null; } catch { return "can’t be read, enter it again"; } };
  return { on: s.on, username: s.username, apiKey: hint(s.apiKey), apiSecret: hint(s.apiSecret), password: s.password ? "••••" : null };
}

const typed = z.string().trim().max(300);
export const PortalInput = z.object({ on: z.boolean(), apiKey: typed, apiSecret: typed, username: typed, password: typed });

/**
 * Blank keeps the saved value. It is switched on only after both logins worked with exactly these values.
 * `seen`: what the form showed when it was opened. The switch or user name someone else saved meanwhile is kept.
 */
export async function savePortal(typed: z.infer<typeof PortalInput>, seen: unknown, gstin: string, admin: Admin): Promise<{ on: boolean; note?: string }> {
  const was = await stored();
  const { value: { on, username }, others } = mergeForm({ on: typed.on, username: typed.username }, seen, was, k => (k === "on" ? "the switch" : "the user name"));
  const input = { ...typed, on, username };
  const next: Stored = { ...was, on: input.on, username: input.username };
  for (const k of ["apiKey", "apiSecret", "password"] as const) if (input[k]) next[k] = encryptSecret(input[k]);
  if (next.on) {
    if (!next.apiKey || !next.apiSecret || !next.username || !next.password) throw badRequest("Fill in all four boxes to switch it on.");
    const p = opened(next);
    // a test key answers with made-up numbers, which must never end up on a real invoice
    if (/^(key|secret)_test/.test(p.apiKey)) throw badRequest("This is a test key. Automatic registration needs the live key of Sandbox.co.in (it starts with key_live).");
    try { await openPortal(p, gstin); } catch (err) { throw noAnswerAs(err, "The GST service did not answer. Nothing is saved. Try again in a few minutes."); }
  }
  await getDb().insert(schema.settings).values({ key: KEY, value: next, updatedBy: admin.id })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: next, updatedBy: admin.id, updatedAt: new Date() } });
  await audit(admin, "invoice.portal", undefined, { on: was.on, username: was.username }, { on: next.on, username: next.username, changed: (["apiKey", "apiSecret", "password"] as const).filter(k => input[k]) });
  return { on, ...(others && { note: OTHERS_KEPT }) };
}

export const noAnswerAs = (err: unknown, message: string) => (err instanceof NoAnswer ? new AppError(503, "gst_no_answer", message) : err);

/* ---------- talking to it ---------- */

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => !!x && typeof x === "object" && !Array.isArray(x);

async function call(path: string, headers: Record<string, string>, body?: unknown, ms = 12_000): Promise<Json> {
  let status = 0, answer: unknown = null;
  try {
    const res = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(ms),
      headers: { accept: "application/json", "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    status = res.status;
    answer = await res.json();
  } catch (err) {
    log("warn", "gst service: no answer", { path: path.split("?")[0], status, err: String(err) });
  }
  if (status >= 400 && status < 500) {
    if (status === 401 || status === 403) forget();
    const said = isObject(answer) ? String(answer.message ?? "") : "";
    log("warn", "gst service refused", { path: path.split("?")[0], status, said: said.slice(0, 200) });
    throw badRequest(`Sandbox.co.in refused the request${said ? `: ${said.slice(0, 200)}` : ""} (${status}). Check the API key, the secret and the balance of that account.`);
  }
  if (!isObject(answer) || status !== 200) throw new NoAnswer();
  return isObject(answer.data) ? answer.data : answer;
}

type Tokens = { key: string; api?: { token: string; until: number }; irp?: { token: string; until: number } };
const g = globalThis as unknown as { __pwmGst?: Tokens };
const forget = () => { g.__pwmGst = undefined; };
const tokensFor = (p: Portal, gstin: string) => {
  const key = sha256(JSON.stringify([p, gstin]));
  return g.__pwmGst?.key === key ? g.__pwmGst : (g.__pwmGst = { key });
};
const fresh = (t?: { token: string; until: number }) => (t && t.until > Date.now() + 5 * 60_000 ? t.token : null);

async function apiToken(p: Portal, t: Tokens) {
  const saved = fresh(t.api);
  if (saved) return saved;
  const token = (await call("/authenticate", { "x-api-key": p.apiKey, "x-api-secret": p.apiSecret }, {})).access_token;
  if (typeof token !== "string") throw new NoAnswer();
  t.api = { token, until: Date.now() + 23 * 3600_000 };
  return token;
}

const refusals = (d: Json) => (Array.isArray(d.ErrorDetails) ? d.ErrorDetails.filter(isObject) : []).map(e => ({ code: String(e.ErrorCode ?? ""), text: String(e.ErrorMessage ?? "").slice(0, 300) }));
const inWords = (list: { code: string; text: string }[]) => list.map(e => `${e.text.replace(/[.\s]+$/, "")} (${e.code})`).join(". ");

/** Signs in to the government's system for this company. Called before anything is locked, so a slow login holds nobody up. */
export async function openPortal(p: Portal, gstin: string): Promise<string> {
  const t = tokensFor(p, gstin), saved = fresh(t.irp);
  if (saved) return saved;
  const d = await call("/gst/compliance/e-invoice/tax-payer/authenticate?force=true", { authorization: await apiToken(p, t), "x-api-key": p.apiKey }, { username: p.username, password: p.password, gstin });
  if (typeof d.access_token === "string") {
    const until = Number(d.expiry);
    t.irp = { token: d.access_token, until: until > Date.now() ? until : Date.now() + 3600_000 };
    return t.irp.token;
  }
  const no = refusals(d);
  if (!no.length) throw new NoAnswer();
  throw badRequest(`The government’s e-invoice system refused the login: ${inWords(no)}. Check the API user name, its password and the company GSTIN in Invoice setup.`);
}

type Doc = { kind: InvoiceKind; number: string; /** dd/mm/yyyy */ date: string; seller: string; buyer: string; total: number };
const PATH = "/gst/compliance/e-invoice/tax-payer/invoice";

/**
 * Registers one document and gives back its number (IRN) and signed QR code. Throws a message to show when the
 * government refused it (it is not registered then), and NoAnswer when that can't be told.
 */
export async function register(p: Portal, body: unknown, doc: Doc): Promise<EInvoice> {
  const send = async (path: string, data?: unknown) => call(path, { authorization: await openPortal(p, doc.seller), "x-api-key": p.apiKey }, data, 25_000);
  let d = await send(PATH, body), no = refusals(d);
  if (no.some(e => e.code === "1005")) { forget(); d = await send(PATH, body); no = refusals(d); } // the login ran out early
  if (Number(d.Status) === 1 && isObject(d.Data)) {
    // it is registered now: whatever is wrong with the answer, the document may not be taken back
    try { return readEInvoice(JSON.stringify(d.Data), doc); } catch (err) { log("error", "gst: the answer does not fit the document", { number: doc.number, err: String(err) }); throw new NoAnswer(); }
  }
  if (no.some(e => e.code === "2150")) {
    // an earlier try did arrive, or it was registered by hand
    const q = new URLSearchParams({ document_type: doc.kind === "invoice" ? "INV" : "CRN", document_number: doc.number, document_date: doc.date });
    const had = await send(`${PATH}?${q}`);
    if (isObject(had.Data)) {
      try { return readEInvoice(JSON.stringify(had.Data), doc); } catch (err) { throw badRequest(`${doc.number} is already registered with the government, with other details. ${(err as Error).message} Raise the next number in Invoice setup if that number was used somewhere else.`); }
    }
    const why = refusals(had);
    if (!why.length) throw new NoAnswer();
    throw badRequest(`${doc.number} is already registered with the government, but its QR code can’t be fetched any more: ${inWords(why)}. Download its JSON file from the e-invoice portal.`);
  }
  if (!no.length) throw new NoAnswer();
  log("warn", "gst: document refused", { number: doc.number, codes: no.map(e => e.code) });
  throw badRequest(`The government’s e-invoice system refused it: ${inWords(no)}.`);
}

/** The registered name and address of a business, from the GST records. */
export async function lookupBusiness(p: Portal, gstin: string): Promise<{ party: Party; status: string }> {
  const t = tokensFor(p, gstin);
  const d = await call("/gst/compliance/public/gstin/search", { authorization: await apiToken(p, t), "x-api-key": p.apiKey }, { gstin });
  const x = d.data;
  if (!isObject(x)) {
    if (isObject(d.error)) throw badRequest(`The GST records have nothing for this GSTIN: ${String(d.error.message ?? "").slice(0, 200)}.`);
    throw new NoAnswer();
  }
  const a = isObject(x.pradr) && isObject(x.pradr.addr) ? x.pradr.addr : {};
  const s = (v: unknown) => String(v ?? "").trim();
  return {
    status: s(x.sts),
    party: { name: (s(x.lgnm) || s(x.tradeNam)).slice(0, 160), address: [a.flno, a.bno, a.bnm, a.st, a.locality].map(s).filter(Boolean).join(", ").slice(0, 600), city: (s(a.loc) || s(a.dst)).slice(0, 120), pincode: s(a.pncd).slice(0, 10), state: gstin.slice(0, 2) },
  };
}
