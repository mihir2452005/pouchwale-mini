import "./(site)/globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { Mada, Mulish } from "next/font/google";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";

/**
 * The page for any address that doesn't exist (the shop and the admin have separate layouts, so this one stands
 * alone). The words are in Admin → Website content → Page not found & error page.
 */
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

export async function generateMetadata(): Promise<Metadata> {
  const { pages, site } = await getContent();
  return { title: `${pages.notFoundTitle} · ${site.titleTemplate}`, robots: { index: false, follow: false } };
}

export default async function GlobalNotFound() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const t = content.pages;
  return (
    <html lang="en-IN" className={`${mada.variable} ${mulish.variable}`}>
      <body className="min-h-screen bg-yellow">
        <main className="container-pw grid min-h-screen content-center justify-items-start gap-4 py-16">
          <h1 className="pw-mega max-sm:!text-[44px]">{t.notFoundTitle}</h1>
          <p className="lead max-w-[52ch]">{fillTokens(t.notFoundBody, content, {}, rulesOf(pricing))}</p>
          <Link href="/" className="btn btn-pink btn-pop mt-2">{t.notFoundButton}</Link>
        </main>
      </body>
    </html>
  );
}
