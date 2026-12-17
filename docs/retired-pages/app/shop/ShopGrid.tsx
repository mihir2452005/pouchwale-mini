"use client";

import { useState } from "react";
import { FINISHES, PRODUCTS, type FinishId } from "@/lib/catalog";
import ProductCard from "@/components/products/ProductCard";
import FinishToggle from "@/components/products/FinishToggle";
import { useReveals } from "@/animations/gsap";

export default function ShopGrid() {
  const scope = useReveals<HTMLElement>();
  const [finish, setFinish] = useState<FinishId>("matte");

  return (
    <section ref={scope} className="bg-white py-16 md:py-24">
      <div className="container-pw">
        <div data-reveal className="flex flex-wrap items-center justify-between gap-4">
          <p className="meta">{PRODUCTS.length} pouches · printed with your artwork</p>
          <div className="flex items-center gap-4">
            <span className="meta hidden sm:inline">{FINISHES.find(f => f.id === finish)!.note}</span>
            <FinishToggle id="shop" value={finish} onChange={setFinish} />
          </div>
        </div>
        <div data-reveal="stagger" className="mt-8 grid gap-8 md:grid-cols-2">
          {PRODUCTS.map((p, i) => <ProductCard key={p.id} product={p} finish={finish} index={i} />)}
        </div>
      </div>
    </section>
  );
}
