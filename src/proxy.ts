import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { deviceOf, isVisitorId, recordEvent, VISITOR_COOKIE } from "@/server/store";
import { hasDatabase } from "@/server/db";

/**
 * Anonymous visit counting for the admin dashboard, without touching the shop's pages:
 * each browser gets a random visitor id in a first-party cookie, and every full page load of the shop
 * is counted once. Never a name, number or IP. Admin pages, the API and files are left alone.
 */
export function proxy(req: NextRequest, event: NextFetchEvent) {
  const res = NextResponse.next();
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
  if (hasDatabase()) {
    const ref = req.headers.get("referer");
    let referrer: string | null = null;
    try { referrer = ref ? new URL(ref).host : null; } catch {}
    if (referrer === req.nextUrl.host) referrer = null;
    event.waitUntil(recordEvent({
      type: "page_view", visitorId, path: req.nextUrl.pathname, referrer, device: deviceOf(req.headers.get("user-agent") ?? ""),
    }).catch(() => {}));
  }
  return res;
}

export const config = {
  // the shop's pages only: not the admin panel, the API, Next's own files or anything with a file extension
  matcher: ["/((?!admin|api|_next|.*\\.[\\w]+$).*)"],
};
