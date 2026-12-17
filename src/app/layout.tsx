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
import Cursor from "@/components/ui/Cursor";
import IntroLoader from "@/components/intro/IntroLoader";
import { INTRO_SEEN_KEY } from "@/components/intro/keys";

// Brand pairing: Mada 900 capitals for headlines and figures, Mulish for everything you read or press.
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: { default: "Pouchwale Mini — Custom printed pouches, dispatched in 9 working days", template: "%s · Pouchwale Mini" },
  description:
    "Design your custom-printed stand-up pouch online. Matte or gloss, 500 to 2,000 pieces, instant price, artwork upload, secure payment — dispatched in 9 working days.",
  // Staging preview: keep it out of search engines until launch.
  robots: { index: false, follow: false },
};

// Before first paint:
//  - motion-ok: hide scroll-revealed elements (only when motion is allowed), so nothing flashes
//  - intro: first visit to the homepage (or ?intro) shows the intro over the page
const headScript = `try{var d=document.documentElement,r=matchMedia('(prefers-reduced-motion: reduce)').matches,q=new URLSearchParams(location.search).has('intro');if(!r)d.classList.add('motion-ok');if(location.pathname==='/'&&(q||(!r&&!localStorage.getItem('${INTRO_SEEN_KEY}'))))d.classList.add('intro')}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${mada.variable} ${mulish.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript }} />
      </head>
      <body className="min-h-screen">
        <IntroLoader />
        <SmoothScroll />
        <Header />
        <main className="pt-[78px]">
          {/* One place for every prototype caveat, instead of notes scattered through the pages */}
          <p className="border-b-2 border-ink bg-yellow-tint px-4 py-1.5 text-center text-[11px] sm:text-[12px] font-extrabold uppercase leading-4 tracking-[0.04em] text-ink">
            Staging preview<span className="max-sm:hidden"> — prices, payment, OTP and photos are placeholders</span><span className="sm:hidden"> · placeholder prices</span>.
          </p>
          {children}
        </main>
        <Footer />
        <CartDrawer />
        <Suspense fallback={null}><LegalDrawer /></Suspense>
        <PouchStage />
        <Cursor />
      </body>
    </html>
  );
}
