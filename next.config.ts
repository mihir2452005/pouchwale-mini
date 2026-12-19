import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // one "page not found" for every unknown address (the shop and the admin have separate root layouts)
  experimental: { globalNotFound: true },
  partialPrefetching: true,
  // server-only packages used by the backend (database, Excel downloads)
  serverExternalPackages: ["exceljs", "pg"],
  // The site is one page of three slides now; old addresses still land on the right slide.
  async redirects() {
    const to = (source: string, destination: string) => ({ source, destination, permanent: false });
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
      // policies open as a panel over the page
      { source: "/legal", has: [{ type: "query", key: "doc", value: "(?<doc>privacy|cookies|terms)" }], destination: "/?legal=:doc", permanent: false },
      to("/legal", "/?legal=privacy"),
      to("/privacy", "/?legal=privacy"),
      to("/cookies", "/?legal=cookies"),
      to("/terms", "/?legal=terms"),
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
