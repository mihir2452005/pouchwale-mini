"use client";

import { useState } from "react";
import type { FinishId } from "@/lib/catalog";
import { useCatalog, useContent } from "@/content/SiteProvider";
import { useReveals } from "@/animations/gsap";
import ProductCard from "@/components/products/ProductCard";
import FinishToggle from "@/components/products/FinishToggle";

export default function Products() {
  const scope = useReveals<HTMLElement>();
  const [finish, setFinish] = useState<FinishId>("matte");
  const { finishes, products: list } = useCatalog();
  const { products: c } = useContent();

  return (
    <section ref={scope} id="products" className="bg-white py-24 md:py-32">
      <div className="container-pw">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <h2 data-reveal="lines" className="pw-h1">
              <span className="line-mask"><span>{c.heading1}</span></span>
              <span className="line-mask"><span>{c.heading2}</span></span>
            </h2>
            <p data-reveal="text" className="lead mt-6 max-w-[48ch]">{c.intro}</p>
          </div>
          <div data-reveal>
            <FinishToggle id="home" value={finish} onChange={setFinish} />
            <p className="meta mt-3">{finishes.find(f => f.id === finish)!.note}</p>
          </div>
        </div>

        <div data-reveal="toss-each" className="mt-12 grid gap-8 md:grid-cols-2">
          {list.map((p, i) => <ProductCard key={p.id} product={p} finish={finish} index={i} />)}
        </div>
      </div>
    </section>
  );
}
