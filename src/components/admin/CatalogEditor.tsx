"use client";

import { useState } from "react";
import { savePricing } from "@/app/admin/actions";
import { FINISHES, PRODUCTS, QUANTITIES, SIZES, type Config, type SizeDims, type SizeId } from "@/lib/catalog";
import { useSave } from "./useSave";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const priceKey = (c: Config) => `${c.product}|${c.finish}|${c.size}|${c.qty}`;

/**
 * The price list: one price per piece for every pouch × finish × size × quantity the shop sells, plus GST and shipping.
 * The pouches, finishes, sizes and quantities themselves come from the shop's own catalogue (src/lib/catalog.ts).
 */
export function PricingForm({ initial }: { initial: { perPiece: Record<string, number>; gstRate: number; shippingPaise: number; dims: SizeDims } }) {
  const [dims, setDims] = useState(() => Object.fromEntries(SIZES.map(s => [s.id, { w: String(initial.dims[s.id].w), h: String(initial.dims[s.id].h), g: String(initial.dims[s.id].g) }])) as Record<SizeId, { w: string; h: string; g: string }>);
  const [prices, setPrices] = useState(() => Object.fromEntries(Object.entries(initial.perPiece).map(([k, v]) => [k, (v / 100).toFixed(2)])));
  const [gst, setGst] = useState(String(Math.round(initial.gstRate * 10000) / 100));
  const [ship, setShip] = useState(String(initial.shippingPaise / 100));
  const { run, pending, Notice } = useSave();

  const submit = () => {
    const perPiece: Record<string, number> = {};
    for (const [k, v] of Object.entries(prices)) perPiece[k] = Math.round(num(v) * 100);
    const sizes = Object.fromEntries(SIZES.map(s => [s.id, { w: num(dims[s.id].w), h: num(dims[s.id].h), g: num(dims[s.id].g) }]));
    run(() => savePricing({ perPiece, gstRate: num(gst) / 100, shippingPaise: Math.round(num(ship) * 100), dims: sizes }), "Draft saved. Preview the prices in the designer, then publish.");
  };

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(); }}>
      {PRODUCTS.map(p => (
        <section key={p.id} className="stamp overflow-x-auto p-5 md:p-6">
          <h2 className="pw-h4">{p.name}</h2>
          <p className="meta mt-1">Price per piece in ₹, before GST.</p>
          <table className="mt-4 w-full min-w-[560px] border-collapse text-[14px]">
            <thead>
              <tr className="border-b-2 border-ink text-left">
                <th scope="col" className="py-2 pr-3 text-[12px] font-extrabold uppercase">Finish · size</th>
                {QUANTITIES.map(q => <th key={q} scope="col" className="px-2 py-2 text-[12px] font-extrabold uppercase">{q.toLocaleString("en-IN")} pcs</th>)}
              </tr>
            </thead>
            <tbody>
              {FINISHES.flatMap(f => SIZES.map(s => (
                <tr key={`${f.id}-${s.id}`} className="border-b border-ink/10">
                  <th scope="row" className="py-2 pr-3 text-left font-bold">{f.name} · {s.name}</th>
                  {QUANTITIES.map(q => {
                    const k = priceKey({ product: p.id, finish: f.id, size: s.id, qty: q });
                    return (
                      <td key={q} className="px-2 py-1.5">
                        <input aria-label={`${p.short}, ${f.name}, ${s.name}, ${q} pieces: price per piece in rupees`} className="field !py-2 !px-3 tabular-nums"
                          type="number" step="0.01" min={0.01} required value={prices[k] ?? ""} onChange={e => setPrices(x => ({ ...x, [k]: e.target.value }))} />
                      </td>
                    );
                  })}
                </tr>
              )))}
            </tbody>
          </table>
        </section>
      ))}
      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Pouch sizes</h2>
        <p className="meta mt-1">Width × height × bottom gusset, in mm. The designer, the 3D pouch and new orders use them; names are under Website content.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {SIZES.map(s => (
            <fieldset key={s.id} className="rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[13px] font-extrabold uppercase tracking-[0.04em]">{s.name}</legend>
              <div className="grid grid-cols-3 gap-2">
                {(["w", "h", "g"] as const).map(k => (
                  <label key={k}><span className="field-label">{k === "w" ? "Width" : k === "h" ? "Height" : "Gusset"}</span>
                    <input className="field !px-3 !py-2 tabular-nums" type="number" step="1" min={k === "g" ? 0 : 40} max={k === "h" ? 1000 : k === "w" ? 800 : 400} required
                      aria-label={`${s.name} ${k === "w" ? "width" : k === "h" ? "height" : "gusset"} in mm`}
                      value={dims[s.id][k]} onChange={e => setDims(x => ({ ...x, [s.id]: { ...x[s.id], [k]: e.target.value } }))} />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </section>
      <section className="stamp grid gap-4 p-5 sm:grid-cols-2 md:p-6">
        <label><span className="field-label">GST (%)</span><input className="field" type="number" step="0.01" min={0} max={50} value={gst} onChange={e => setGst(e.target.value)} required /></label>
        <label><span className="field-label">Shipping per order (₹)</span><input className="field" type="number" step="0.01" min={0} value={ship} onChange={e => setShip(e.target.value)} required />
          <span className="meta mt-1 block">0 shows as free shipping.</span></label>
      </section>
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-pink btn-pop" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button><Notice /></div>
    </form>
  );
}
