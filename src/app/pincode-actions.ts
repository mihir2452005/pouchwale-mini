"use server";

import { bridged } from "@/server/bridge";
import { fromV1 } from "@/server/v1-client";
import { findPincode } from "@/server/pincodes";
import { log } from "@/server/errors";
import { PIN_RE, everydayCity, tidyName } from "@/lib/pincodes";

export type PincodeReply = { ok: true; city: string; state: string } | { ok: false; reason: "notFound" | "offline" };

/** Answers kept for a day on each site, so a busy checkout asks once per pincode. */
const DAY = 24 * 60 * 60 * 1000;
const memo = new Map<string, { at: number; reply: PincodeReply }>();

/** Backup for pincodes our directory doesn't have yet (or before it is loaded): India Post's public service. */
async function fromIndiaPost(pin: string): Promise<PincodeReply> {
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`India Post answered ${res.status}`);
    const [body] = await res.json() as [{ Status?: string; PostOffice?: { District?: string; State?: string }[] | null }];
    // one pincode covers several post offices, and an odd one can sit in the next district
    // (400001 lists Elephanta Caves under Raigarh): take the district most of them share
    const count = new Map<string, number>();
    for (const o of body?.PostOffice ?? []) if (o.District?.trim()) count.set(o.District.trim(), (count.get(o.District.trim()) ?? 0) + 1);
    const city = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const state = body?.PostOffice?.find(o => o.District?.trim() === city)?.State ?? "";
    return body?.Status === "Success" && city ? { ok: true, city: everydayCity(tidyName(city), state), state: tidyName(state) } : { ok: false, reason: "notFound" };
  } catch (err) {
    log("warn", "India Post pincode lookup failed", { err: String(err) });
    return { ok: false, reason: "offline" };
  }
}

/** On v1 (and any site with a database): our directory first, India Post for anything it doesn't have. */
async function lookupHere(pin: string): Promise<PincodeReply> {
  const own = await findPincode(pin).catch(err => { log("warn", "pincode directory read failed", { err: String(err) }); return null; });
  return own ? { ok: true, city: everydayCity(own.city, own.state), state: own.state } : fromIndiaPost(pin);
}

/**
 * Server Function: the city (district) and state for an Indian pincode. The sample kit form and checkout use it to
 * fill in the city. The live website has no database, so it asks v1 over the bridge (India Post if v1 can't answer).
 */
export async function lookupPincode(pin: unknown): Promise<PincodeReply> {
  if (typeof pin !== "string" || !PIN_RE.test(pin)) return { ok: false, reason: "notFound" };
  const hit = memo.get(pin);
  if (hit && Date.now() - hit.at < DAY) return hit.reply;
  const reply = bridged() ? await fromV1("lookupPincode", [pin], lookupHere, () => fromIndiaPost(pin)) : await lookupHere(pin);
  if (reply.ok || reply.reason === "notFound") { // a failed lookup is tried again next time
    if (memo.size > 5000) memo.clear();
    memo.set(pin, { at: Date.now(), reply });
  }
  return reply;
}
