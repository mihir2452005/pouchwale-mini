import type { NextConfig } from "next";

/**
 * Content Security Policy: what a page may load and talk to. Only this site and Razorpay (its checkout script,
 * payment window and images). So a script slipped into a page can't load code from elsewhere or send data anywhere
 * else. Inline scripts stay allowed because Next.js's page bootstrap is inline (a nonce would stop the shop being
 * cached); 'unsafe-eval' and the websocket only on a developer's computer (React's dev tools and hot reload).
 */
function csp(prod: boolean) {
  const razorpay = "https://*.razorpay.com";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${prod ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${razorpay}`,
    "font-src 'self' data:",
    `connect-src 'self' ${razorpay}${prod ? "" : " ws: wss:"}`,
    `frame-src 'self' ${razorpay}`,
    // the 3D pouch and the artwork preview (PDF, PSD, TIFF) work on files in the browser
    "worker-src 'self' blob:",
    "media-src 'self' blob: data:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    ...(prod ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** A name for this build, the same in the pages and on the server, so an open page can tell that a newer version is up. */
process.env.PW_BUILD ??= `${process.env.RENDER_GIT_COMMIT?.slice(0, 7) || "local"}-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  env: { PW_BUILD: process.env.PW_BUILD },
  /* config options here */
  cacheComponents: true,
  // one "page not found" for every unknown address (the shop and the admin have separate root layouts)
  experimental: { globalNotFound: true },
  partialPrefetching: true,
  // The live shop's build asks the replica for the words and prices, and the replica may be asleep (free plan). Next.js
  // stops such a wait at 90% of this many seconds: it must stay above BUILD_WAIT_MS in src/server/live.ts.
  staticPageGenerationTimeout: 240,
  // server-only packages used by the backend (database, Excel downloads, order PDFs, email pictures)
  serverExternalPackages: ["@napi-rs/canvas", "exceljs", "pg", "pdfkit"],
  // don't tell visitors which framework serves the site
  poweredByHeader: false,
  // Security headers on every page, file and API answer (both sites are HTTPS-only on Render).
  async headers() {
    // HTTPS-only rules apply on the internet; a developer's computer serves plain http://localhost
    const prod = process.env.NODE_ENV === "production";
    return [{
      source: "/:path*",
      headers: [
        // browsers only ever use HTTPS for this site, for 2 years (http:// is already redirected by Render)
        ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
        { key: "X-Content-Type-Options", value: "nosniff" },
        // no other site may show these pages in a frame (the admin's own preview still can)
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        // other sites only learn "pouchwale-mini.onrender.com", never the page or its query
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
      ],
    }, {
      // an uploaded image sends its own, stricter policy (no scripts at all), which this one would replace
      source: "/((?!api/v1/media/).*)",
      headers: [{ key: "Content-Security-Policy", value: csp(prod) }],
    }, {
      // Next.js lets a browser reuse its old copy of a ready-made page for a year. After an update that copy brings the
      // old version's code into a new page, which then crashes. So: always ask first ...
      source: "/:page(|privacy|cookies|terms)",
      headers: [{ key: "Cache-Control", value: "private, no-cache" }],
    }, {
      // the logo is on every page: a browser keeps it for a day, then checks for a newer one while showing it
      source: "/brand/logo-full-:name.svg",
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }, {
      // ... and page data fetched ahead (links) is never kept after the tab is closed
      source: "/:path*",
      has: [{ type: "query", key: "_rsc" }],
      headers: [{ key: "Cache-Control", value: "private, no-store" }],
    }];
  },
  // The site is one page of three slides now; old addresses still land on the right slide.
  async redirects() {
    // Permanent (308) on the launched shop, so links to old addresses pass their search value on;
    // temporary elsewhere, so a test copy never teaches browsers a redirect it might later drop.
    const permanent = process.env.SITE_INDEXABLE === "true";
    const to = (source: string, destination: string) => ({ source, destination, permanent });
    return [
      ...["/shop", "/guide", "/help", "/contact", "/about"].map(s => to(s, "/")),
      // "Your orders" lives at /account (the person button)
      to("/track", "/account"),
      to("/orders", "/account"),
      to("/order", "/#order"),
      to("/configure", "/#order"),
      to("/checkout", "/#checkout"),
      to("/cart", "/#checkout"),
      to("/sample", "/#sample-kit"),
      // each policy has its own page
      { source: "/legal", has: [{ type: "query", key: "doc", value: "(?<doc>privacy|cookies|terms)" }], destination: "/:doc", permanent },
      to("/legal", "/privacy"),
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
