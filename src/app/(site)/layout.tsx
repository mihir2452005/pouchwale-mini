import { Suspense } from "react";
import Header from "@/components/navigation/Header";
import CartDrawer from "@/components/cart/CartDrawer";
import LegalDrawer from "@/components/legal/LegalDrawer";
import Footer from "@/components/layout/Footer";
import SmoothScroll from "@/components/layout/SmoothScroll";
import PouchStage from "@/components/three/PouchStage";
import Cursor from "@/components/ui/Cursor";
import IntroLoader from "@/components/intro/IntroLoader";
import Beacon from "@/components/analytics/Beacon";
import Banner from "@/components/layout/Banner";
import { INTRO_SEEN_KEY } from "@/components/intro/keys";

// Before first paint:
//  - motion-ok: hide scroll-revealed elements (only when motion is allowed), so nothing flashes
//  - intro: first visit to the homepage (or ?intro) shows the intro over the page
const headScript = `try{var d=document.documentElement,r=matchMedia('(prefers-reduced-motion: reduce)').matches,q=new URLSearchParams(location.search).has('intro');if(!r)d.classList.add('motion-ok');if(location.pathname==='/'&&(q||(!r&&!localStorage.getItem('${INTRO_SEEN_KEY}'))))d.classList.add('intro')}catch(e){}`;

/** The shop's frame: header, footer, drawers, the shared 3D stage and the intro. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: headScript }} />
      <IntroLoader />
      <SmoothScroll />
      <Header />
      <main className="pt-[78px]">
        <Banner />
        {children}
      </main>
      <Footer />
      <CartDrawer />
      <Suspense fallback={null}><LegalDrawer /></Suspense>
      <PouchStage />
      <Cursor />
      <Suspense fallback={null}><Beacon /></Suspense>
    </>
  );
}
