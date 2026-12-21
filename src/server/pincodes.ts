import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { AppError, badRequest, log } from "./errors";
import { decryptSecret, encryptSecret, hasSettingsSecret } from "./secrets";
import { MIN_PINCODES, PINCODE_RULES, PIN_RE, PincodeTally, type PincodeRow } from "@/lib/pincodes";

/**
 * The pincode directory: our own copy of India's pincodes (city and state for each), so checkout and the sample kit
 * form fill in the city without asking another service. Loaded and refreshed from Admin → Payments, OTP & email:
 * downloaded from data.gov.in with the admin's free API key, or from an uploaded CSV of the same directory.
 */

/** data.gov.in resource "All India Pincode Directory till last month" (Department of Posts) */
const RESOURCE = "5c2f62fe-5afa-4119-a499-fec9d604d5bd";
const API = `https://api.data.gov.in/resource/${RESOURCE}`;
const PAGE = 5000;
const MONTH = 30 * 24 * 60 * 60 * 1000;

type Stored = {
  apiKey: string | null;
  importedAt: string | null;
  /** the government list's own "last updated" date at the time of our copy */
  datasetUpdated: string | null;
  count: number;
  source: "data.gov.in" | "csv" | null;
  /** PINCODE_RULES the saved list was worked out with (missing: the first rules) */
  rules?: number;
};
const EMPTY: Stored = { apiKey: null, importedAt: null, datasetUpdated: null, count: 0, source: null };

async function readStored(): Promise<Stored> {
  if (!hasDatabase()) return EMPTY;
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, "pincodes")).limit(1);
  return { ...EMPTY, ...(row?.value as Partial<Stored> | undefined) };
}

async function writeStored(next: Stored, adminId: string | null) {
  await getDb().insert(schema.settings).values({ key: "pincodes", value: next, updatedBy: adminId })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: next, updatedBy: adminId, updatedAt: new Date() } });
}

/* ---------- lookup ---------- */

/** A pincode's entry from our copy (district, state, main post office town, inside the city?), or null. */
export async function findPincode(pin: string): Promise<{ city: string; state: string; town: string | null; urban: boolean | null } | null> {
  if (!hasDatabase() || !PIN_RE.test(pin)) return null;
  const [row] = await getDb().select({ city: schema.pincodes.city, state: schema.pincodes.state, town: schema.pincodes.town, urban: schema.pincodes.urban })
    .from(schema.pincodes).where(eq(schema.pincodes.pincode, pin)).limit(1);
  return row ?? null;
}

/**
 * For a pincode missing from the list (700098): the city its neighbours belong to, when the list's plain city
 * pincodes with the same first four digits all say one city. India Post alone can't tell.
 */
export async function nearbyCity(pin: string): Promise<string | null> {
  if (!hasDatabase() || !PIN_RE.test(pin)) return null;
  const rows = await getDb().selectDistinct({ city: schema.pincodes.city }).from(schema.pincodes)
    .where(sql`${schema.pincodes.pincode} like ${pin.slice(0, 4) + "%"} and ${schema.pincodes.urban} and ${schema.pincodes.town} is null`).limit(2);
  return rows.length === 1 ? rows[0].city : null;
}

/**
 * Lookup answers kept for a day on this site (see lookupPincode), so a busy checkout asks once per pincode.
 * Cleared whenever the list is replaced.
 */
export const answers = new Map<string, { at: number; reply: unknown }>();

/* ---------- the government list ---------- */

type ApiPage = { total?: number; count?: number; updated_date?: string; records?: { pincode?: unknown; district?: unknown; statename?: unknown; officename?: unknown; officetype?: unknown; delivery?: unknown; latitude?: unknown; longitude?: unknown }[]; error?: string; message?: string };

async function getPage(key: string, offset: number, limit: number): Promise<ApiPage> {
  const q = new URLSearchParams({ "api-key": key, format: "json", offset: String(offset), limit: String(limit), fields: "pincode,district,statename,officename,officetype,delivery,latitude,longitude" });
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${API}?${q}`, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
      const body = await res.json().catch(() => ({})) as ApiPage;
      if (res.status === 401 || res.status === 403 || /key/i.test(body.error ?? "")) throw badRequest("data.gov.in did not accept this API key. Check it on data.gov.in → My Account.");
      if (!res.ok) throw new Error(`data.gov.in answered ${res.status}`);
      return body;
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (attempt >= 3) throw err;
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
}

/** The government list's "last updated" date, or null when it can't be checked right now. */
async function govUpdated(key: string) {
  try {
    const page = await Promise.race([getPage(key, 0, 1), new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 8000))]);
    return page.updated_date ?? null;
  } catch {
    return null;
  }
}

/* ---------- swapping in a new list ---------- */

/** Replaces the whole directory in one transaction: visitors see the old list until the new one is complete. */
async function replaceAll(rows: PincodeRow[], meta: { source: Stored["source"]; datasetUpdated: string | null }, adminId: string | null) {
  const clean = rows.filter(r => PIN_RE.test(r.pincode) && r.city && r.city.length <= 80 && r.state.length <= 80 && (r.town?.length ?? 0) <= 80)
    .map(r => ({ pincode: r.pincode, city: r.city, state: r.state, town: r.town || null, urban: r.urban ?? null }));
  const unique = [...new Map(clean.map(r => [r.pincode, r])).values()];
  if (unique.length < MIN_PINCODES) throw badRequest(`Only ${unique.length.toLocaleString("en-IN")} pincodes found; a full list has about 19,000. The saved list was kept.`);
  await getDb().transaction(async tx => {
    await tx.execute(sql`DELETE FROM ${schema.pincodes}`);
    for (let i = 0; i < unique.length; i += 1000) await tx.insert(schema.pincodes).values(unique.slice(i, i + 1000));
  });
  const before = await readStored();
  await writeStored({ ...before, importedAt: new Date().toISOString(), datasetUpdated: meta.datasetUpdated, count: unique.length, source: meta.source, rules: PINCODE_RULES }, adminId);
  answers.clear(); // a new list: answers given from the old one are forgotten at once
  return unique.length;
}

/* ---------- the admin side ---------- */

type Job = { startedAt: number; done: number; total: number; error: string | null; finished: number | null; count: number | null };
/** the download running on this server, if any (one at a time) */
let job: Job | null = null;

export async function getPincodeView() {
  const s = await readStored();
  const key = s.apiKey ? safeDecrypt(s.apiKey) : null;
  const latest = key ? await govUpdated(key) : null;
  const old = !s.importedAt || Date.now() - Date.parse(s.importedAt) > MONTH;
  const newer = !!latest && (!s.datasetUpdated || Date.parse(latest) > Date.parse(s.datasetUpdated));
  // lists worked out with older rules (no towns, fewer city pincodes) stay usable until loaded again
  const needsTowns = s.count > 0 && (s.rules ?? 1) < PINCODE_RULES;
  return {
    secretReady: hasSettingsSecret(),
    apiKey: key ? `••••${key.slice(-4)}` : s.apiKey ? "saved, but unreadable: enter it again" : null,
    count: s.count, importedAt: s.importedAt, datasetUpdated: s.datasetUpdated, source: s.source,
    latest, due: s.count === 0 || old || newer || needsTowns, newer, needsTowns,
    job: job && (!job.finished || Date.now() - job.finished < 10 * 60_000) ? { ...job } : null,
  };
}
export type PincodeView = Awaited<ReturnType<typeof getPincodeView>>;

function safeDecrypt(sealed: string) {
  try { return decryptSecret(sealed); } catch { return null; }
}

/** Saves (or, with "", removes) the data.gov.in API key, after checking that data.gov.in accepts it. */
export async function savePincodeKey(key: string, adminId: string) {
  if (!hasSettingsSecret()) throw badRequest("Set SETTINGS_SECRET on the site first, so the key can be stored encrypted.");
  const s = await readStored();
  if (!key) { await writeStored({ ...s, apiKey: null }, adminId); return "Key removed."; }
  if (!/^[0-9a-z]{20,80}$/i.test(key)) throw badRequest("That doesn't look like a data.gov.in API key (letters and numbers only).");
  const page = await getPage(key, 0, 1).catch(err => { throw err instanceof AppError ? err : badRequest("Couldn't reach data.gov.in to check the key. Try again in a minute."); });
  if (!page.total) throw badRequest("data.gov.in answered, but without the pincode list. Check the key.");
  await writeStored({ ...s, apiKey: encryptSecret(key) }, adminId);
  return `Key saved. data.gov.in lists ${page.total.toLocaleString("en-IN")} post offices.`;
}

/** Starts the download from data.gov.in; it keeps running after the admin's click returns (see getPincodeView().job). */
export async function startGovDownload(adminId: string) {
  if (job && !job.finished) throw badRequest("An update is already running.");
  const s = await readStored();
  const key = s.apiKey ? safeDecrypt(s.apiKey) : null;
  if (!key) throw badRequest("Save your data.gov.in API key first.");
  const run: Job = { startedAt: Date.now(), done: 0, total: 0, error: null, finished: null, count: null };
  job = run;
  return async () => {
    try {
      const tally = new PincodeTally();
      let offset = 0, updated: string | null = null;
      for (;;) {
        const page = await getPage(key, offset, PAGE);
        run.total = page.total ?? run.total;
        updated ??= page.updated_date ?? null;
        const recs = page.records ?? [];
        for (const r of recs) tally.add(r.pincode, r.district, r.statename, r.officename, r.officetype, r.delivery, r.latitude, r.longitude);
        offset += recs.length;
        run.done = offset;
        if (!recs.length || offset >= run.total) break;
      }
      if (run.total && offset < run.total * 0.95) throw badRequest(`The download stopped at ${offset.toLocaleString("en-IN")} of ${run.total.toLocaleString("en-IN")} post offices. The saved list was kept.`);
      run.count = await replaceAll(tally.rows(), { source: "data.gov.in", datasetUpdated: updated }, adminId);
    } catch (err) {
      run.error = err instanceof AppError ? err.message : "The download failed. The saved list was kept; try again later.";
      log("warn", "pincode download failed", { err: String(err) });
    } finally {
      run.finished = Date.now();
    }
  };
}

/** A CSV the admin uploaded, already turned into one row per pincode in their browser. */
export async function importUploadedRows(rows: PincodeRow[], adminId: string) {
  if (job && !job.finished) throw badRequest("An update is already running.");
  return replaceAll(rows, { source: "csv", datasetUpdated: null }, adminId);
}

/** Parts of an upload still arriving (the list is sent in a few pieces), by upload id. */
const staged = new Map<string, { adminId: string; at: number; parts: (PincodeRow[] | undefined)[] }>();

/** One piece of an uploaded CSV; the directory is replaced once every piece is in. Returns the count when done. */
export async function stageUploadPart(id: string, part: number, parts: number, rows: PincodeRow[], adminId: string) {
  for (const [k, v] of staged) if (Date.now() - v.at > 10 * 60_000) staged.delete(k);
  if (!Number.isInteger(parts) || parts < 1 || parts > 20 || !Number.isInteger(part) || part < 0 || part >= parts) throw badRequest("Upload the file again.");
  const s = staged.get(id) ?? { adminId, at: Date.now(), parts: new Array(parts).fill(undefined) };
  if (s.adminId !== adminId || s.parts.length !== parts) throw badRequest("Upload the file again.");
  s.parts[part] = rows;
  s.at = Date.now();
  staged.set(id, s);
  if (s.parts.some(p => !p)) return null;
  staged.delete(id);
  return importUploadedRows(s.parts.flatMap(p => p!), adminId);
}
