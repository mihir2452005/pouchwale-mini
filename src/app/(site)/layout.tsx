import type { Metadata } from "next";
import { Mada, Mulish } from "next/font/google";
import "./globals.css";
import Header from "@/components/navigation/Header";
import { Suspense } from "react";
import CartDrawer from "@/components/cart/CartDrawer";
import LegalDrawer from "@/components/legal/LegalDrawer";
import Footer from "@/components/layout/Footer";
import SmoothScroll from "@/components/layout/SmoothScroll";
import PouchStage from "@/components/three/PouchStage";
import { SiteProvider } from "@/content/SiteProvider";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";
import PreviewBanner from "@/components/preview/PreviewBanner";

// Brand pairing: Mada 900 capitals for headlines and figures, Mulish for everything you read or press.
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

// Title and description come from Admin → Website content → Browser title & search.
export async function generateMetadata(): Promise<Metadata> {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  const { site } = content;
  return {
    title: { default: fill(site.title), template: `%s · ${fill(site.titleTemplate)}` },
    description: fill(site.description),
    // Staging preview: keep it out of search engines until launch.
    robots: { index: false, follow: false },
  };
}

// Before first paint: hide scroll-revealed elements (only when motion is allowed), so nothing flashes.
// The site opens straight on the intro slide — the pouch-birth film was retired (docs/retired-pages/intro-born).
const headScript = `try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion-ok')}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // the shop's text and logo, as edited in Admin → Website content (cached; refreshed when an admin saves)
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  return (
    <html lang="en" className={`${mada.variable} ${mulish.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript }} />
      </head>
      <body className="min-h-screen">
        <SiteProvider content={content} dims={pricing.dims} rules={rulesOf(pricing)}>
        <SmoothScroll />
        <Header />
        <main className="pt-[78px]">
          {children}
        </main>
        <Footer />
        <CartDrawer />
        <Suspense fallback={null}><LegalDrawer /></Suspense>
        <PouchStage />
        </SiteProvider>
        <Suspense fallback={null}><PreviewBanner /></Suspense>
      </body>
    </html>
  );
}
