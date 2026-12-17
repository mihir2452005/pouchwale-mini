"use client";

import { useState } from "react";
import { saveCatalog, savePricing } from "@/app/admin/actions";
import { QUANTITIES, priceKey, type CatalogData } from "@/lib/catalog";
import { useSave } from "./useSave";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Names, sizes, company details and the order rules. Product, finish and size IDs are fixed; their wording is not. */
export function CatalogForm({ initial }: { initial: CatalogData }) {
  const [c, setC] = useState(initial);
  const { run, pending, Notice } = useSave();
  const upd = <K extends "products" | "finishes" | "sizes">(list: K, i: number, patch: Partial<CatalogData[K][number]>) =>
    setC(s => ({ ...s, [list]: s[list].map((x, j) => (j === i ? { ...x, ...patch } : x)) }));

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); run(() => saveCatalog(c), "Saved. The shop shows it now."); }}>
      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Pouches</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {c.products.map((p, i) => (
            <fieldset key={p.id} className="grid gap-3 rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[12px] font-extrabold uppercase tracking-[0.05em]">{p.zipper ? "With zipper" : "Without zipper"}</legend>
              <label><span className="field-label">Name</span><input className="field" value={p.name} onChange={e => upd("products", i, { name: e.target.value })} required maxLength={120} /></label>
              <label><span className="field-label">Short name</span><input className="field" value={p.short} onChange={e => upd("products", i, { short: e.target.value })} required maxLength={120} /></label>
              <label><span className="field-label">Tagline</span><input className="field" value={p.tagline} onChange={e => upd("products", i, { tagline: e.target.value })} maxLength={200} /></label>
              <label><span className="field-label">Best for</span><input className="field" value={p.bestFor} onChange={e => upd("products", i, { bestFor: e.target.value })} maxLength={200} /></label>
            </fieldset>
          ))}
        </div>
      </section>

      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Finishes</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {c.finishes.map((f, i) => (
            <fieldset key={f.id} className="grid gap-3 rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[12px] font-extrabold uppercase tracking-[0.05em]">Finish {i + 1}</legend>
              <label><span className="field-label">Name</span><input className="field" value={f.name} onChange={e => upd("finishes", i, { name: e.target.value })} required maxLength={120} /></label>
              <label><span className="field-label">Note</span><input className="field" value={f.note} onChange={e => upd("finishes", i, { note: e.target.value })} maxLength={200} /></label>
            </fieldset>
          ))}
        </div>
      </section>

      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Sizes</h2>
        <p className="meta mt-1">Width × height × bottom gusset, in mm. The 3D pouch follows these.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {c.sizes.map((s, i) => (
            <fieldset key={s.id} className="grid gap-3 rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[12px] font-extrabold uppercase tracking-[0.05em]">Size {i + 1}</legend>
              <label><span className="field-label">Name</span><input className="field" value={s.name} onChange={e => upd("sizes", i, { name: e.target.value })} required maxLength={120} /></label>
              <div className="grid grid-cols-3 gap-2">
                {(["w", "h", "g"] as const).map(d => (
                  <label key={d}><span className="field-label">{{ w: "Width", h: "Height", g: "Gusset" }[d]}</span>
                    <input className="field !px-3" type="number" min={10} max={2000} required value={s.dims[d]}
                      onChange={e => upd("sizes", i, { dims: { ...s.dims, [d]: Math.round(num(e.target.value)) } })} /></label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </section>

      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Company and order rules</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label><span className="field-label">Legal name</span><input className="field" value={c.company.legal} onChange={e => setC(s => ({ ...s, company: { ...s.company, legal: e.target.value } }))} required /></label>
          <label><span className="field-label">Email</span><input className="field" type="email" value={c.company.email} onChange={e => setC(s => ({ ...s, company: { ...s.company, email: e.target.value } }))} required /></label>
          <label><span className="field-label">Phone</span><input className="field" value={c.company.phone} onChange={e => setC(s => ({ ...s, company: { ...s.company, phone: e.target.value } }))} required /></label>
          <label className="md:col-span-2"><span className="field-label">Address</span><input className="field" value={c.company.address} onChange={e => setC(s => ({ ...s, company: { ...s.company, address: e.target.value } }))} required /></label>
          <label><span className="field-label">Quantity tolerance (± pieces)</span><input className="field" type="number" min={0} max={5000} value={c.qtyTolerance} onChange={e => setC(s => ({ ...s, qtyTolerance: Math.round(num(e.target.value)) }))} required /></label>
          <label><span className="field-label">Dispatch promise (working days)</span><input className="field" type="number" min={1} max={60} value={c.dispatchDays} onChange={e => setC(s => ({ ...s, dispatchDays: Math.round(num(e.target.value)) }))} required />
            <span className="meta mt-1 block">The home page timeline animation is drawn for 9 days; its text follows this number.</span></label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-pink btn-pop" disabled={pending}>{pending ? "Saving…" : "Save products and details"}</button><Notice /></div>
    </form>
  );
}

/** The price list: one price per piece for every pouch × finish × size × quantity, in rupees. */
export function PricingForm({ catalog, initial }: { catalog: CatalogData; initial: { perPiece: Record<string, number>; gstRate: number; shippingPaise: number } }) {
  const [prices, setPrices] = useState(() => Object.fromEntries(Object.entries(initial.perPiece).map(([k, v]) => [k, (v / 100).toFixed(2)])));
  const [gst, setGst] = useState(String(Math.round(initial.gstRate * 10000) / 100));
  const [ship, setShip] = useState(String(initial.shippingPaise / 100));
  const { run, pending, Notice } = useSave();

  const submit = () => {
    const perPiece: Record<string, number> = {};
    for (const [k, v] of Object.entries(prices)) perPiece[k] = Math.round(num(v) * 100);
    run(() => savePricing({ perPiece, gstRate: num(gst) / 100, shippingPaise: Math.round(num(ship) * 100) }), "Prices saved. New quotes use them now.");
  };

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(); }}>
      {catalog.products.map(p => (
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
              {catalog.finishes.flatMap(f => catalog.sizes.map(s => (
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
      <section className="stamp grid gap-4 p-5 sm:grid-cols-2 md:p-6">
        <label><span className="field-label">GST (%)</span><input className="field" type="number" step="0.01" min={0} max={50} value={gst} onChange={e => setGst(e.target.value)} required /></label>
        <label><span className="field-label">Shipping per order (₹)</span><input className="field" type="number" step="0.01" min={0} value={ship} onChange={e => setShip(e.target.value)} required />
          <span className="meta mt-1 block">0 shows as free shipping.</span></label>
      </section>
      <div className="flex flex-wrap items-center gap-3"><button className="btn btn-pink btn-pop" disabled={pending}>{pending ? "Saving…" : "Save prices"}</button><Notice /></div>
    </form>
  );
}
