import type { Metadata } from "next";
import { Mada, Mulish } from "next/font/google";
import "./globals.css";
import Header from "@/components/navigation/Header";
import { Suspense } from "react";
import CartDrawer from "@/components/cart/CartDrawer";
import LegalDrawer from "@/components/legal/LegalDrawer";
import Footer from "@/components/layout/Footer";
import SmoothScroll from "@/components/layout/SmoothScroll";
import SiteUpdates from "@/components/layout/SiteUpdates";
import CountVisit from "@/components/layout/CountVisit";
import JourneyTime from "@/components/layout/JourneyTime";
import PouchStage from "@/components/three/PouchStage";
import { SiteProvider } from "@/content/SiteProvider";
import { getContent, getPricing, rulesOf, siteVersion } from "@/server/site";
import { fillTokens } from "@/content/text";
import PreviewBanner from "@/components/preview/PreviewBanner";
import VisualEditGate from "@/components/visual/VisualEditGate";
import { screenHeightScript } from "@/lib/screen-height";
import { siteCss } from "@/content/layout";
import { INDEXABLE, SHARE_IMAGE, SITE_URL } from "@/lib/seo";

// Brand pairing: Mada 900 capitals for headlines and figures, Mulish for everything you read or press.
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

// Title and description come from Admin → Website content → Browser title & search.
export async function generateMetadata(): Promise<Metadata> {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  const { site } = content;
  const title = fill(site.title), description = fill(site.description), name = fill(site.titleTemplate);
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: title, template: `%s · ${name}` },
    description,
    // Search engines may list the shop only where SITE_INDEXABLE=true (the live shop after launch), never the test copy.
    robots: INDEXABLE ? { index: true, follow: true } : { index: false, follow: false },
    // the preview shown when the link is shared (WhatsApp, LinkedIn, X…); the picture is drawn by share.png/route.tsx
    openGraph: { type: "website", siteName: name, title, description, url: "/", locale: "en_IN", images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}

// Before first paint: hide scroll-revealed elements (only when motion is allowed), so nothing flashes.
// The site opens straight on the intro slide — the pouch-birth film was retired (docs/retired-pages/intro-born).
const headScript = `try{if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion-ok')}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // the shop's text and logo, as edited in Admin → Website content (cached; refreshed when an admin saves)
  const [content, pricing, version] = await Promise.all([getContent(), getPricing(), siteVersion()]);
  // colours and moved parts from Admin → Visual editor (empty until something is changed)
  const style = siteCss(content.theme, content.layout.elements);
  return (
    <html lang="en-IN" className={`${mada.variable} ${mulish.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript + screenHeightScript }} />
        {/* only checked values (#colours, numbers, part names) reach this, see src/content/layout.ts */}
        <style id="pw-site-style" dangerouslySetInnerHTML={{ __html: style }} />
      </head>
      <body className="min-h-screen">
        <SiteProvider content={content} dims={pricing.dims} rules={rulesOf(pricing)} version={version ?? ""}>
        <SmoothScroll />
        <Header />
        <main className="pt-[var(--header-h)]">
          {children}
        </main>
        <Footer />
        <CartDrawer />
        <Suspense fallback={null}><LegalDrawer /></Suspense>
        <PouchStage />
        <SiteUpdates />
        <CountVisit />
        <JourneyTime />
        <VisualEditGate />
        </SiteProvider>
        <Suspense fallback={null}><PreviewBanner /></Suspense>
      </body>
    </html>
  );
}
