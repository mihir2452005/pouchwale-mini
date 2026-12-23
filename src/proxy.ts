import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { deviceOf, isVisitorId, recordEvent, VISITOR_COOKIE } from "@/server/store";
import { hasDatabase } from "@/server/db";
import { ADMIN_COOKIE, adminDetour, adminFromToken } from "@/server/auth";
import { log } from "@/server/errors";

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
 * Anonymous visit counting for the admin dashboard, without touching the shop's pages:
 * each browser gets a random visitor id in a first-party cookie, and every full page load of the shop
 * is counted once. Never a name, number or IP. Admin pages, the API and files are left alone.
 */
export async function proxy(req: NextRequest, event: NextFetchEvent) {
  // the live site has no database and no admin panel: /admin is answered "not found" before any page runs
  if (req.nextUrl.pathname === "/admin" || req.nextUrl.pathname.startsWith("/admin/")) {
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
  // no database (the live site): no visit counting, so no visitor cookie either; wake v1 for the shop's actions
  if (!hasDatabase()) {
    wakeV1(event);
    return res;
  }
  const isPageLoad = req.method === "GET" && req.headers.get("sec-fetch-dest") !== "iframe"
    && !req.headers.get("rsc") && !req.headers.get("next-router-prefetch") && req.headers.get("purpose") !== "prefetch"
    && (req.headers.get("accept") ?? "").includes("text/html");
  // not a visit: an admin previewing unpublished changes
  if (!isPageLoad || req.cookies.has("__prerender_bypass")) return res;

  let visitorId = req.cookies.get(VISITOR_COOKIE)?.value;
  if (!isVisitorId(visitorId)) {
    visitorId = crypto.randomUUID();
    res.cookies.set(VISITOR_COOKIE, visitorId, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
    });
  }
  const ref = req.headers.get("referer");
  let referrer: string | null = null;
  try { referrer = ref ? new URL(ref).host : null; } catch {}
  if (referrer === req.nextUrl.host) referrer = null;
  event.waitUntil(recordEvent({
    type: "page_view", visitorId, path: req.nextUrl.pathname, referrer, device: deviceOf(req.headers.get("user-agent") ?? ""),
  }).catch(() => {}));
  return res;
}

export const config = {
  // the admin panel (only to hide it on the live site), and the shop's pages: not the API, Next's own files or anything with a file extension
  matcher: ["/admin", "/admin/:path*", "/((?!admin|api|_next|.*\\.[\\w]+$).*)"],
};
