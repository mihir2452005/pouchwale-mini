import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { hasDatabase } from "@/server/db";
import { ADMIN_COOKIE, adminDetour, adminFromToken } from "@/server/auth";
import { log } from "@/server/errors";
import { busyPage, overloaded, tooManyCalls } from "@/server/flood";

/**
 * On v1 on the internet (a database, and LIVE_SITE_URL naming the live website): where shop visitors are sent.
 * null = the shop is open here (the live website itself, a developer's computer, or V1_PUBLIC_SHOP=true).
 */
function v1ShopClosedTo() {
  if (process.env.NODE_ENV !== "production" || !hasDatabase() || process.env.V1_PUBLIC_SHOP === "true") return null;
  const live = process.env.LIVE_SITE_URL?.trim().replace(/\/+$/, "");
  try { return live ? new URL(live).origin : null; } catch { return null; }
}

const woke = globalThis as unknown as { __pwmV1WokenAt?: number };

/**
 * The live site: v1 (Render free plan) falls asleep when idle and takes about a minute to wake. The first page a
 * visitor opens nudges it awake in the background (at most every 4 minutes), so it is up before they reach the
 * OTP, sample kit or checkout.
 */
function wakeV1(event: NextFetchEvent) {
  const src = process.env.LIVE_SOURCE_URL?.trim().replace(/\/+$/, "");
  if (!src || Date.now() - (woke.__pwmV1WokenAt ?? 0) < 4 * 60_000) return;
  woke.__pwmV1WokenAt = Date.now();
  event.waitUntil(fetch(`${src}/api/v1/health`, { cache: "no-store", signal: AbortSignal.timeout(90_000) })
    .then(r => r.body?.cancel()).catch(() => {}));
}

/**
 * Decides who sees which pages: no admin panel on the live site, and no second public shop on v1.
 * Visits are counted by the page itself, not here (src/app/api/v1/visit), so programs fetching pages are not visitors.
 */
export async function proxy(req: NextRequest, event: NextFetchEvent) {
  // floods first, before any other work. The admin panel gets more (a whole office can share a connection) and never
  // waits for "busy": the team must be able to get in during an attack.
  const admin = req.nextUrl.pathname === "/admin" || req.nextUrl.pathname.startsWith("/admin/");
  if (tooManyCalls(req.headers, admin ? 4 : 1)) return busyPage(429, 60);
  // buttons (POST: OTP, order, payment) and signed-in customers are let through
  if (!admin && (req.method === "GET" || req.method === "HEAD") && !req.cookies.has("pwm_customer") && overloaded()) return busyPage(503, 5);
  // the live site has no database and no admin panel: /admin is answered "not found" before any page runs
  if (admin) {
    return hasDatabase() ? NextResponse.next() : new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  // v1 (the database and admin panel) is not a second public shop: visitors are sent to the live website, and
  // the shop's Server Functions refuse them here. Signed-in admins (and their previews) still see v1's shop.
  const live = v1ShopClosedTo();
  if (live && !req.cookies.has(ADMIN_COOKIE) && !req.cookies.has("__prerender_bypass")) {
    if (req.method === "GET" || req.method === "HEAD") return NextResponse.redirect(new URL(req.nextUrl.pathname + req.nextUrl.search, live), 307);
    return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  // the cookie is there, but the login behind it may have ended or be unfinished (two-step, starting password): send
  // the admin to fix that, instead of a shop whose buttons all fail. Buttons pressed later are checked in shopAction.
  if (live && (req.method === "GET" || req.method === "HEAD")) {
    const detour = await adminFromToken(req.cookies.get(ADMIN_COOKIE)?.value).then(adminDetour)
      .catch(err => { log("warn", "could not check the admin login for v1's shop", { err: String(err) }); return null; });
    if (detour) return NextResponse.redirect(new URL(detour, req.nextUrl), 307);
  }
  const res = NextResponse.next();
  // no database (the live site): wake v1 for the shop's actions
  if (!hasDatabase()) wakeV1(event);
  return res;
}

export const config = {
  // the admin panel (only to hide it on the live site), and the shop's pages: not the API, Next's own files or anything with a file extension
  matcher: ["/admin", "/admin/:path*", "/((?!admin|api|_next|.*\\.[\\w]+$).*)"],
};
