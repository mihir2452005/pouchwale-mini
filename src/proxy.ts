import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { deviceOf, isVisitorId, recordEvent, VISITOR_COOKIE } from "@/server/store";
import { hasDatabase } from "@/server/db";

/**
 * Anonymous visit counting for the admin dashboard, without touching the shop's pages:
 * each browser gets a random visitor id in a first-party cookie, and every full page load of the shop
 * is counted once. Never a name, number or IP. Admin pages, the API and files are left alone.
 */
export function proxy(req: NextRequest, event: NextFetchEvent) {
  // the live site has no database and no admin panel: /admin is answered "not found" before any page runs
  if (req.nextUrl.pathname === "/admin" || req.nextUrl.pathname.startsWith("/admin/")) {
    return hasDatabase() ? NextResponse.next() : new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  const res = NextResponse.next();
  // no database (the live site): no visit counting, so no visitor cookie either
  if (!hasDatabase()) return res;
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
