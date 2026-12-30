"use client";

import { useRef, useState } from "react";
import { Globe } from "lucide-react";
import { saveAndPublishPricing, savePricing } from "@/app/admin/actions";
import { FINISHES, PRODUCTS, SIZES, type ShopRules, type SizeDims, type SizeId } from "@/lib/catalog";
import { useSave } from "./useSave";

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const MAX_QTYS = 6;
/** one row of the price tables: a pouch × finish × size, without the quantity */
const rowKey = (product: string, finish: string, size: string) => `${product}|${finish}|${size}`;
const ROWS = PRODUCTS.flatMap(p => FINISHES.flatMap(f => SIZES.map(s => rowKey(p.id, f.id, s.id))));

type Initial = { perPiece: Record<string, number>; gstRate: number; shippingPaise: number; dims: SizeDims } & ShopRules;

/**
 * The price list: one price per piece for every pouch × finish × size × quantity the shop sells, plus GST and shipping,
 * the quantities on offer, the ± pieces allowance, the dispatch time and the pouch sizes. The pouches, finishes and
 * sizes themselves come from the shop's own catalogue (src/lib/catalog.ts).
 */
export function PricingForm({ initial, goesLive }: { initial: Initial; goesLive: boolean }) {
  const [dims, setDims] = useState(() => Object.fromEntries(SIZES.map(s => [s.id, { w: String(initial.dims[s.id].w), h: String(initial.dims[s.id].h), g: String(initial.dims[s.id].g) }])) as Record<SizeId, { w: string; h: string; g: string }>);
  // the quantity columns: each has a stable id, so its prices stay with it when its number is changed
  const nextId = useRef(initial.quantities.length);
  const [cols, setCols] = useState(() => initial.quantities.map((q, i) => ({ id: i, qty: String(q) })));
  const [prices, setPrices] = useState(() => Object.fromEntries(ROWS.map(r => [r, Object.fromEntries(initial.quantities.map((q, i) => {
    const v = initial.perPiece[`${r}|${q}`];
    return [i, v === undefined ? "" : (v / 100).toFixed(2)];
  }))])) as Record<string, Record<number, string>>);
  const [tolerance, setTolerance] = useState(String(initial.tolerance));
  const [days, setDays] = useState(String(initial.dispatchDays));
  const [maxMb, setMaxMb] = useState(String(initial.artworkMaxMb));
  const variantPcs = String(initial.variantPcs); // no longer shown: variants have no per-quantity limit
  const [approvalDays, setApprovalDays] = useState(String(initial.approvalDays));
  const [prodDay, setProdDay] = useState(String(initial.productionDay));
  const [qualityDay, setQualityDay] = useState(String(initial.qualityDay));
  const [gst, setGst] = useState(String(Math.round(initial.gstRate * 10000) / 100));
  const [ship, setShip] = useState(String(initial.shippingPaise / 100));
  const [kitShip, setKitShip] = useState(String(initial.kitShippingPaise / 100));
  const { run, pending, Notice } = useSave();

  const addCol = () => setCols(c => [...c, { id: nextId.current++, qty: "" }]);
  const removeCol = (id: number) => setCols(c => c.filter(x => x.id !== id));
  const setPrice = (row: string, col: number, v: string) => setPrices(x => ({ ...x, [row]: { ...x[row], [col]: v } }));
  const colLabel = (qty: string) => (Number(qty) > 0 ? `${Number(qty).toLocaleString("en-IN")} pouches` : "New quantity");

  const form = useRef<HTMLFormElement>(null);
  /** the price list as it is typed now */
  const build = () => {
    // saved smallest first, each quantity with its own column of prices
    const sorted = [...cols].sort((a, b) => num(a.qty) - num(b.qty));
    const perPiece: Record<string, number> = {};
    for (const r of ROWS) for (const c of sorted) perPiece[`${r}|${num(c.qty)}`] = Math.round(num(prices[r]?.[c.id] ?? "") * 100);
    const sizes = Object.fromEntries(SIZES.map(s => [s.id, { w: num(dims[s.id].w), h: num(dims[s.id].h), g: num(dims[s.id].g) }]));
    return {
      perPiece, gstRate: num(gst) / 100, shippingPaise: Math.round(num(ship) * 100), dims: sizes,
      quantities: sorted.map(c => num(c.qty)), tolerance: num(tolerance), dispatchDays: num(days), artworkMaxMb: num(maxMb),
      variantPcs: num(variantPcs), approvalDays: num(approvalDays), productionDay: num(prodDay), qualityDay: num(qualityDay), kitShippingPaise: Math.round(num(kitShip) * 100),
    };
  };
  // what this form started from, or last saved: a price someone else changes meanwhile is kept
  const [was, setWas] = useState(build);
  const submit = (live: boolean) => {
    const list = build(), saved = () => setWas(list);
    // a slip of the decimal point sells pouches for nothing
    const cheap = Object.values(list.perPiece).filter(p => p < 100);
    if (cheap.length && !confirm(`${cheap.length === 1 ? "1 price is" : `${cheap.length} prices are`} below ₹1 a pouch (the lowest is ₹${Math.min(...cheap) / 100}). Is that right?`)) return;
    if (!live) run(() => savePricing(list, was), "Draft saved. Preview the prices in the designer, then publish.", saved);
    else if (form.current?.reportValidity() && confirm(goesLive ? "Put these prices and sizes on the live website? New orders use them straight away."
      : "Save these prices and sizes on v1? The live website keeps its prices until a superadmin sends these.")) run(() => saveAndPublishPricing(list, was), "", saved);
  };

  return (
    <form ref={form} className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(false); }}>
      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Quantities & dispatch</h2>
        <p className="meta mt-1">The pack sizes customers can pick, smallest first. Each quantity gets its own column of prices below. A cart line for a quantity you remove is taken out of the customer&apos;s cart.</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          {cols.map((c, i) => (
            <div key={c.id} className="flex items-end gap-1">
              <label><span className="field-label">Quantity {i + 1} (pouches)</span>
                <input className="field w-[140px] !px-3 !py-2 tabular-nums" type="number" step="1" min={1} max={1000000} required
                  value={c.qty} onChange={e => setCols(x => x.map(y => (y.id === c.id ? { ...y, qty: e.target.value } : y)))} />
              </label>
              {cols.length > 1 && (
                <button type="button" className="btn btn-outline !px-3 !py-2" aria-label={`Remove quantity ${i + 1}`} onClick={() => removeCol(c.id)}>Remove</button>
              )}
            </div>
          ))}
          {cols.length < MAX_QTYS && <button type="button" className="btn btn-outline !py-2" onClick={addCol}>Add a quantity</button>}
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label><span className="field-label">Allowance for each variant (+ or - pouches)</span>
            <input className="field tabular-nums" type="number" step="1" min={0} max={100000} required value={tolerance} onChange={e => setTolerance(e.target.value)} />
            <span className="meta mt-1 block">Shown as {"{tolerance}"} in the website text, e.g. &ldquo;Each variant will be + or - 200 pouches&rdquo;.</span></label>
          <label><span className="field-label">Dispatch time (working days)</span>
            <input className="field tabular-nums" type="number" step="1" min={1} max={90} required value={days} onChange={e => setDays(e.target.value)} />
            <span className="meta mt-1 block">Shown as {"{days}"} in the website text, on the hero seal and in order tracking. Counted from the artwork approval.</span></label>
          <label><span className="field-label">In production on working day</span>
            <input className="field tabular-nums" type="number" step="1" min={1} max={90} required value={prodDay} onChange={e => setProdDay(e.target.value)} />
            <span className="meta mt-1 block">Counted from the artwork approval. Only for orders approved before the production stages existed. Newer ones move when Printing is marked done.</span></label>
          <label><span className="field-label">Quality checked on working day</span>
            <input className="field tabular-nums" type="number" step="1" min={1} max={90} required value={qualityDay} onChange={e => setQualityDay(e.target.value)} />
            <span className="meta mt-1 block">Also only for those older orders.</span></label>
          <label><span className="field-label">Approve artwork within (days of the order)</span>
            <input className="field tabular-nums" type="number" step="1" min={1} max={90} required value={approvalDays} onChange={e => setApprovalDays(e.target.value)} />
            <span className="meta mt-1 block">When the customer approves the design within this many days of the order, the dispatch time above is guaranteed and the customer sees a countdown marked &ldquo;Guaranteed&rdquo;. Approved later, the countdown is marked &ldquo;Estimated&rdquo;. Orders already approved keep their date. Shown as {"{approvalDays}"} in the website text.</span></label>
          <label><span className="field-label">Largest artwork file (MB)</span>
            <input className="field tabular-nums" type="number" step="1" min={1} max={2000} required value={maxMb} onChange={e => setMaxMb(e.target.value)} />
            <span className="meta mt-1 block">The biggest file a customer can upload after paying. Files are kept in the website&apos;s database, so large files fill it quickly. Shown as {"{maxMb}"} in the website text.</span></label>
        </div>
      </section>
      {PRODUCTS.map(p => (
        <section key={p.id} className="stamp overflow-x-auto p-5 md:p-6">
          <h2 className="pw-h4">{p.name}</h2>
          <p className="meta mt-1">Price per pouch in ₹, before GST.</p>
          <table className="mt-4 w-full min-w-[560px] border-collapse text-[14px]">
            <thead>
              <tr className="border-b-2 border-ink text-left">
                <th scope="col" className="py-2 pr-3 text-[12px] font-extrabold uppercase">Finish · size</th>
                {cols.map(c => <th key={c.id} scope="col" className="px-2 py-2 text-[12px] font-extrabold uppercase">{colLabel(c.qty)}</th>)}
              </tr>
            </thead>
            <tbody>
              {FINISHES.flatMap(f => SIZES.map(s => {
                const r = rowKey(p.id, f.id, s.id);
                return (
                  <tr key={r} className="border-b border-ink/10">
                    <th scope="row" className="py-2 pr-3 text-left font-bold">{f.name} · {s.name}</th>
                    {cols.map(c => (
                      <td key={c.id} className="px-2 py-1.5">
                        <input aria-label={`${p.short}, ${f.name}, ${s.name}, ${colLabel(c.qty)}: price per pouch in rupees`} className="field !py-2 !px-3 tabular-nums"
                          type="number" step="0.01" min={0.01} required value={prices[r]?.[c.id] ?? ""} onChange={e => setPrice(r, c.id, e.target.value)} />
                      </td>
                    ))}
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </section>
      ))}
      <section className="stamp p-5 md:p-6">
        <h2 className="pw-h4">Pouch sizes</h2>
        <p className="meta mt-1">Height × width × bottom gusset, in mm. The designer, the 3D pouch and new orders use them; names are under Website content.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {SIZES.map(s => (
            <fieldset key={s.id} className="rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[13px] font-extrabold uppercase tracking-[0.04em]">{s.name}</legend>
              <div className="grid grid-cols-3 gap-2">
                {(["h", "w", "g"] as const).map(k => (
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
        <label><span className="field-label">Sample kit shipping, GST included (₹)</span><input className="field" type="number" step="0.01" min={0} value={kitShip} onChange={e => setKitShip(e.target.value)} required />
          <span className="meta mt-1 block">The kit is free; customers pay this online before it is sent. 0 = nothing to pay.</span></label>
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-pink btn-pop" disabled={pending} onClick={() => submit(true)}><Globe size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Working…" : goesLive ? "Save and make live" : "Save on v1"}</button>
        <button className="btn btn-outline" disabled={pending}>Save draft</button><Notice /></div>
    </form>
  );
}
