"use server";

import { bridged } from "@/server/bridge";
import { fromV1 } from "@/server/v1-client";
import { answers, findPincode, nearbyCity } from "@/server/pincodes";
import { log } from "@/server/errors";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { PIN_RE, PincodeTally, cityChoices, tidyName } from "@/lib/pincodes";

/**
 * `city` is the best guess and is filled in; `choices` (best first) are shown as taps under the city box when there
 * is more than one: the town and the district for a town pincode (Kadi · Mehsana), the city and the town otherwise.
 */
export type PincodeReply = { ok: true; city: string; state: string; choices: string[] } | { ok: false; reason: "notFound" | "offline" };

const DAY = 24 * 60 * 60 * 1000;

const answer = (e: Parameters<typeof cityChoices>[0]): PincodeReply => {
  const choices = cityChoices(e);
  return { ok: true, city: choices[0], state: tidyName(e.state), choices };
};

/** Backup for pincodes our directory doesn't have yet (or before it is loaded): India Post's public service. */
async function fromIndiaPost(pin: string, nearby: string | null = null): Promise<PincodeReply> {
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`India Post answered ${res.status}`);
    const [body] = await res.json() as [{ Status?: string; PostOffice?: { Name?: string; BranchType?: string; DeliveryStatus?: string; District?: string; State?: string }[] | null }];
    const offices = body?.Status === "Success" ? body.PostOffice ?? [] : [];
    const tally = new PincodeTally();
    for (const o of offices) tally.add(pin, o.District, o.State, o.Name, o.BranchType, o.DeliveryStatus);
    const [row] = tally.rows();
    if (!row) return { ok: false, reason: "notFound" };
    // one pincode alone can't be matched to its city's head office: several village branch offices mean a town
    // pincode; otherwise the city its neighbours in our list belong to, if they agree, with the area as a choice
    const villages = offices.filter(o => /^branch/i.test(o.BranchType ?? "") && !/non/i.test(o.DeliveryStatus ?? "")).length >= 3;
    if (nearby && !villages) return answer({ ...row, city: nearby, urban: true });
    return answer({ ...row, urban: row.urban || !villages });
  } catch (err) {
    log("warn", "India Post pincode lookup failed", { err: String(err) });
    return { ok: false, reason: "offline" };
  }
}

/** On v1 (and any site with a database): our directory first, India Post for anything it doesn't have. */
async function lookupHere(pin: string): Promise<PincodeReply> {
  // a visitor types a few pincodes at most, but many customers can share one mobile network address; a bot walking
  // through all ~19,000 pincodes from one address still takes about half a day
  try { await rateLimit(`pincode:${(await clientInfo()).ip}`, 300, 600); } catch { return { ok: false, reason: "offline" }; }
  const own = await findPincode(pin).catch(err => { log("warn", "pincode directory read failed", { err: String(err) }); return null; });
  if (own) return answer(own);
  return fromIndiaPost(pin, await nearbyCity(pin).catch(() => null));
}

/**
 * Server Function: the city for an Indian pincode, with the other likely choice. The sample kit form and checkout
 * use it to fill in the city. The live website has no database, so it asks v1 over the bridge (India Post if v1 can't answer).
 */
export async function lookupPincode(pin: unknown): Promise<PincodeReply> {
  if (typeof pin !== "string" || !PIN_RE.test(pin)) return { ok: false, reason: "notFound" };
  // the live website asks v1 every time: v1 keeps the answers, and forgets them when a new list is loaded there
  // (a short wait only: the browser runs these one after another, so the OTP would wait too while v1 wakes up)
  if (bridged()) return fromV1("lookupPincode", [pin], lookupHere, () => fromIndiaPost(pin), { timeoutMs: 8_000 });
  const hit = answers.get(pin);
  if (hit && Date.now() - hit.at < DAY) return hit.reply as PincodeReply;
  const reply = await lookupHere(pin);
  if (reply.ok || reply.reason === "notFound") { // a failed lookup is tried again next time
    if (answers.size > 5000) answers.clear();
    answers.set(pin, { at: Date.now(), reply });
  }
  return reply;
}
