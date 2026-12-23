import type { Metadata } from "next";
import { Mada, Mulish } from "next/font/google";
import "../(site)/globals.css";
import "./admin.css";

// The same brand fonts as the shop: Mada 900 for headlines, Mulish for everything you read or press.
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

// The admin panel never appears in search engines.
export const metadata: Metadata = { title: { default: "Admin", template: "%s · Pouchwale Mini admin" }, robots: { index: false, follow: false } };

/**
 * The admin panel's own root layout, separate from the shop's (src/app/(site)/layout.tsx), so the shop's header,
 * cart, footer and 3D pouch never load here and the shop itself is untouched.
 */
export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${mada.variable} ${mulish.variable}`}>
      <body className="admin min-h-screen bg-yellow-tint text-ink">{children}</body>
    </html>
  );
}
