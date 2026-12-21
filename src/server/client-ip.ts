import "server-only";

/**
 * The visitor's IP, for rate limits and the admin login record.
 *
 * Render runs behind Cloudflare, which always sets CF-Connecting-IP itself and overwrites whatever the browser sent.
 * True-Client-IP is NOT used: Cloudflare only overwrites it when a particular setting is on, so a visitor could send
 * a made-up one with every request and slip past every per-IP limit. X-Forwarded-For is similar: Render keeps the
 * value the browser sent and only appends to it, so its FIRST entry can be anything; its LAST entry (added by the
 * nearest proxy) is used when CF-Connecting-IP is missing (a developer's computer).
 */
export function clientIpFrom(h: Headers): string {
  const direct = h.get("cf-connecting-ip");
  if (direct?.trim()) return direct.trim().slice(0, 100);
  const forwarded = h.get("x-forwarded-for")?.split(",").map(s => s.trim()).filter(Boolean);
  if (forwarded?.length) return forwarded[forwarded.length - 1].slice(0, 100);
  return (h.get("x-real-ip")?.trim() || "unknown").slice(0, 100);
}
