import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // server-only libraries loaded from node_modules at runtime instead of bundled
  serverExternalPackages: ["exceljs", "pg"],
  partialPrefetching: true,
  // The site is three pages now (home, order, account); old addresses still land in the right place.
  // Query strings pass through, so /configure?size=l arrives as /order?size=l.
  async redirects() {
    const to = (source: string, destination: string) => ({ source, destination, permanent: false });
    return [
      to("/shop", "/#products"),
      to("/guide", "/#sizes"),
      to("/help", "/#faq"),
      to("/contact", "/#contact"),
      to("/about", "/"),
      to("/configure", "/order"),
      to("/checkout", "/order#checkout"),
      to("/cart", "/order#checkout"),
      to("/track", "/account"),
      // policies open as a panel over the home page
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
