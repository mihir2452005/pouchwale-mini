import type { Metadata } from "next";
import Link from "next/link";
import ShopGrid from "./ShopGrid";
import PageHero from "@/components/layout/PageHero";
import Reveal from "@/components/ui/Reveal";
import { ArrowGo } from "@/components/ui/Hover";
import { CtaCard } from "@/components/ui/blocks";

export const metadata: Metadata = {
  title: "Shop custom pouches",
  description: "Stand-Up Pouch and Stand-Up Pouch with Zipper, in matte or gloss, 3 sizes, 500 to 2,000 pieces.",
};

export default function ShopPage() {
  return (
    <>
      <PageHero title={["Pick a pouch.", "Make it yours."]}
        intro="Two pouches, two finishes, three sizes, three quantities — every one printed with your artwork and dispatched in 9 working days." />
      <ShopGrid />
      <Reveal className="bg-white pb-24">
        <div className="container-pw">
          <CtaCard title="Not sure which to pick?" body="The pouch guide puts zipper against no zipper, matte against gloss and all three sizes side by side.">
            <Link href="/guide" className="btn btn-outline">Open the pouch guide <ArrowGo /></Link>
          </CtaCard>
        </div>
      </Reveal>
    </>
  );
}
