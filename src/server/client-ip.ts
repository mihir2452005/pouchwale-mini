import "server-only";

/**
 * The visitor's IP, for rate limits and the admin login record.
 *
 * Render runs behind Cloudflare, which sets True-Client-IP / CF-Connecting-IP itself and overwrites whatever the
 * browser sent. X-Forwarded-For is different: Render keeps the value the browser sent and only appends to it, so its
 * FIRST entry can be anything the visitor likes. When it is the only header there, its LAST entry (added by the
 * nearest proxy) is used instead.
 */
export function clientIpFrom(h: Headers): string {
  const direct = h.get("true-client-ip") ?? h.get("cf-connecting-ip");
  if (direct?.trim()) return direct.trim().slice(0, 100);
  const forwarded = h.get("x-forwarded-for")?.split(",").map(s => s.trim()).filter(Boolean);
  if (forwarded?.length) return forwarded[forwarded.length - 1].slice(0, 100);
  return (h.get("x-real-ip")?.trim() || "unknown").slice(0, 100);
}
