"use server";

import { log } from "@/server/errors";

export type PincodeReply = { ok: true; city: string; state: string } | { ok: false; reason: "notFound" | "offline" };

/** Answers kept for a day: post office data hardly changes, and the free India Post service can be slow. */
const DAY = 24 * 60 * 60 * 1000;
const memo = new Map<string, { at: number; reply: PincodeReply }>();

/**
 * Server Function: the city (district) and state for an Indian pincode, from India Post's public pincode service.
 * Only the pincode leaves the server. The sample kit form and checkout use it to fill in the city.
 */
export async function lookupPincode(pin: unknown): Promise<PincodeReply> {
  if (typeof pin !== "string" || !/^[1-9]\d{5}$/.test(pin)) return { ok: false, reason: "notFound" };
  const hit = memo.get(pin);
  if (hit && Date.now() - hit.at < DAY) return hit.reply;
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`India Post answered ${res.status}`);
    const [body] = await res.json() as [{ Status?: string; PostOffice?: { District?: string; State?: string; DeliveryStatus?: string }[] | null }];
    const offices = body?.PostOffice ?? [];
    // prefer a post office that delivers; its district is the city people write on a parcel
    const po = offices.find(o => o.DeliveryStatus === "Delivery") ?? offices[0];
    const reply: PincodeReply = body?.Status === "Success" && po?.District
      ? { ok: true, city: po.District.trim(), state: (po.State ?? "").trim() }
      : { ok: false, reason: "notFound" };
    if (memo.size > 5000) memo.clear();
    memo.set(pin, { at: Date.now(), reply });
    return reply;
  } catch (err) {
    log("warn", "pincode lookup failed", { err: String(err) });
    return { ok: false, reason: "offline" };
  }
}
