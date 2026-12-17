"use client";

import Link from "next/link";
import { QUANTITIES, type FinishId, type Product } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import PouchAnchor from "@/components/three/PouchAnchor";

const MEDIA = ["bg-yellow", "bg-blue"];
const DISC = ["bg-pink", "bg-yellow"];

/** One card used on the home page and the shop, so both show products the same way. */
export default function ProductCard({ product, finish, index }: { product: Product; finish: FinishId; index: number }) {
  return (
    <article className="stamp group flex flex-col overflow-hidden">
      <div className={`relative border-b-2 border-ink ${MEDIA[index % 2]}`}>
        <div aria-hidden className={`pw-blob absolute left-1/2 top-1/2 h-[230px] w-[230px] -translate-x-1/2 -translate-y-1/2 border-2 border-ink md:h-[270px] md:w-[270px] ${DISC[index % 2]}`} />
        {/* each card has its own pouch that stays in place (it no longer flies down from the hero) */}
        <Link href={`/order?product=${product.id}`} data-cursor="explore" aria-label={`Configure the ${product.name}`} className="relative block">
          <PouchAnchor actor={`card-${product.id}`} zipper={product.zipper} finish={finish} fit={0.84} rotY={index ? -0.35 : 0.35}
            label={`Illustrative 3D preview of the ${product.name}`} className="h-[320px] transition-transform duration-[360ms] ease-pw group-hover:scale-105 md:h-[360px]" />
        </Link>
      </div>
      <div className="flex flex-1 flex-col p-6 md:p-8">
        <h3 className="pw-h3">{product.name}</h3>
        <p className="mt-3 text-[18px] font-bold">{product.tagline}</p>
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[16px]">
          <dt className="meta">Best for</dt><dd className="font-bold">{product.bestFor}</dd>
          <dt className="meta">Sizes</dt><dd className="font-bold">{useCatalog().sizes.map(s => s.name).join(" | ")}</dd>
          <dt className="meta">Quantities</dt><dd className="font-bold">{QUANTITIES.map(q => q.toLocaleString("en-IN")).join(" | ")} pcs</dd>
        </dl>
        <Link href={`/order?product=${product.id}`} className="btn btn-pink mt-8 self-start">
          <Roll>Configure</Roll> <ArrowGo />
        </Link>
      </div>
    </article>
  );
}
