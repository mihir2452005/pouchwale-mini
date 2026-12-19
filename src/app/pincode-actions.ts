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
    const [body] = await res.json() as [{ Status?: string; PostOffice?: { District?: string; State?: string }[] | null }];
    const offices = body?.PostOffice ?? [];
    // one pincode covers several post offices, and an odd one can sit in the next district
    // (400001 lists Elephanta Caves under Raigarh): take the district most of them share
    const count = new Map<string, number>();
    for (const o of offices) if (o.District?.trim()) count.set(o.District.trim(), (count.get(o.District.trim()) ?? 0) + 1);
    const city = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    const po = offices.find(o => o.District?.trim() === city);
    const reply: PincodeReply = body?.Status === "Success" && city
      ? { ok: true, city, state: (po?.State ?? "").trim() }
      : { ok: false, reason: "notFound" };
    if (memo.size > 5000) memo.clear();
    memo.set(pin, { at: Date.now(), reply });
    return reply;
  } catch (err) {
    log("warn", "pincode lookup failed", { err: String(err) });
    return { ok: false, reason: "offline" };
  }
}
