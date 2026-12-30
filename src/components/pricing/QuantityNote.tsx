"use client";

import { useContent, useFill, useNames, useRules } from "@/content/SiteProvider";

/**
 * How far the pieces made can differ from the pieces ordered, said the same way in the designer and the cart
 * (wording in Admin → Website content; the pieces in Admin → Prices & sizes). Nothing is shown when the allowance is 0.
 *  - `qty`: also gives the example for this quantity
 *  - `rule`: also says what happens with fewer or more pieces
 */
export default function QuantityNote({ qty, rule = false, className = "" }: { qty?: number; rule?: boolean; className?: string }) {
  const { order: t } = useContent();
  const { tolerance } = useRules();
  const { pcs } = useNames();
  const fill = useFill();
  if (!tolerance) return null;
  const example = qty ? fill(t.variantQtyExample, { qty: pcs(qty), min: Math.max(0, qty - tolerance).toLocaleString("en-IN"), max: (qty + tolerance).toLocaleString("en-IN") }) : "";
  return (
    <div role="note" className={`rounded-[14px] border-2 border-ink px-3.5 py-[min(10px,calc(1.2*var(--svh)))] text-ink ${className}`}>
      <p className="text-[15px] font-extrabold leading-[1.35] sm:text-[16px]">{fill(t.variantQtyNote)}</p>
      {example && <p className="mt-0.5 text-[14px] font-bold leading-[1.4]">{example}</p>}
      {rule && t.variantQtyRule && <p className="mt-0.5 text-[13px] font-medium leading-[1.4]">{fill(t.variantQtyRule)}</p>}
    </div>
  );
}
