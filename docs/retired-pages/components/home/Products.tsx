"use client";

import { useState } from "react";
import { FINISHES, PRODUCTS, type FinishId } from "@/lib/catalog";
import { useReveals } from "@/animations/gsap";
import ProductCard from "@/components/products/ProductCard";
import FinishToggle from "@/components/products/FinishToggle";

export default function Products() {
  const scope = useReveals<HTMLElement>();
  const [finish, setFinish] = useState<FinishId>("matte");

  return (
    <section ref={scope} id="products" className="bg-white py-24 md:py-32">
      <div className="container-pw">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <h2 data-reveal="lines" className="pw-h1">
              <span className="line-mask"><span>Two pouches.</span></span>
              <span className="line-mask"><span>Your artwork.</span></span>
            </h2>
            <p data-reveal="text" className="lead mt-6 max-w-[48ch]">
              Both stand tall on the shelf. Pick the zipper if your product needs to stay fresh after opening.
            </p>
          </div>
          <div data-reveal>
            <FinishToggle id="home" value={finish} onChange={setFinish} />
            <p className="meta mt-3">{FINISHES.find(f => f.id === finish)!.note}</p>
          </div>
        </div>

        <div data-reveal="toss-each" className="mt-12 grid gap-8 md:grid-cols-2">
          {PRODUCTS.map((p, i) => <ProductCard key={p.id} product={p} finish={finish} index={i} />)}
        </div>
      </div>
    </section>
  );
}
