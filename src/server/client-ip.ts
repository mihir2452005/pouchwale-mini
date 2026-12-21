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
  if (direct?.trim()) return perVisitor(direct.trim().slice(0, 100));
  const forwarded = h.get("x-forwarded-for")?.split(",").map(s => s.trim()).filter(Boolean);
  if (forwarded?.length) return perVisitor(forwarded[forwarded.length - 1].slice(0, 100));
  return perVisitor((h.get("x-real-ip")?.trim() || "unknown").slice(0, 100));
}

/**
 * IPv6 addresses are counted per /64 block: one home connection or server gets a whole /64 (18 quintillion
 * addresses), so counting single addresses would let one visitor slip past every per-IP limit. IPv4 is unchanged.
 */
export function perVisitor(ip: string): string {
  if (!ip.includes(":")) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.split("%")[0].toLowerCase().split("::");
  const a = head ? head.split(":") : [], b = tail !== undefined && tail ? tail.split(":") : [];
  const groups = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  if (groups.length !== 8 || groups.some(g => !/^[0-9a-f]{1,4}$/.test(g))) return ip;
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
