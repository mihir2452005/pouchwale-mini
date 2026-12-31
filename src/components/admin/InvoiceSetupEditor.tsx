"use client";

import { useState } from "react";
import { saveInvoicing } from "@/app/admin/invoice-actions";
import { formatProblem, numberFrom, type InvoiceSetup } from "@/lib/invoice";
import { Card } from "./ui";
import { useSave } from "./useSave";

type View = { setup: InvoiceSetup; missing: string[]; fy: string; lastInvoice: number; lastCredit: number; nextInvoice: number; nextCredit: number };

/** Admin → Invoice setup. Nothing is made up here: what isn't known yet stays empty and stops approvals. */
export function InvoiceSetupEditor({ initial }: { initial: View }) {
  const [v, setV] = useState({ ...initial.setup, nextInvoice: initial.nextInvoice, nextCredit: initial.nextCredit });
  // an invoice approved meanwhile moved the number on: start again from what is saved
  const revision = JSON.stringify(initial);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) { setSeen(revision); setV({ ...initial.setup, nextInvoice: initial.nextInvoice, nextCredit: initial.nextCredit }); }
  const { run, pending, Notice } = useSave();
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV(s => ({ ...s, [k]: x }));
  const input = (k: "name" | "city" | "pincode" | "gstin" | "hsn" | "shippingHsn" | "unit" | "signatory", label: string, max: number, hint?: string) => (
    <label><span className="field-label">{label}</span><input className="field" maxLength={max} value={v[k]} onChange={e => set(k, k === "gstin" || k === "unit" ? e.target.value.toUpperCase() : e.target.value)} />{hint && <span className="meta mt-1 block">{hint}</span>}</label>
  );
  const area = (k: "address" | "extra" | "bank" | "terms", label: string, max: number, hint?: string) => (
    <label><span className="field-label">{label}</span><textarea className="field min-h-[90px]" maxLength={max} value={v[k]} onChange={e => set(k, e.target.value)} />{hint && <span className="meta mt-1 block">{hint}</span>}</label>
  );
  const numbers = (title: string, f: "invoiceFormat" | "creditFormat", n: "nextInvoice" | "nextCredit", last: number) => {
    const problem = formatProblem(v[f]);
    return (
      <div className="grid content-start gap-3">
        <h3 className="text-[18px] font-extrabold">{title}</h3>
        <label><span className="field-label">Format</span><input className="field" maxLength={30} value={v[f]} onChange={e => set(f, e.target.value)} /></label>
        <label><span className="field-label">Next number</span><input className="field" type="number" min={last + 1} step={1} required value={Number.isNaN(v[n]) ? "" : v[n]} onChange={e => set(n, e.target.valueAsNumber)} /></label>
        <p className="meta">{problem ?? <>The next one is <b>{numberFrom(v[f], initial.fy, v[n] || 1)}</b></>}</p>
      </div>
    );
  };
  return (
    <form className="grid max-w-[900px] gap-6" onSubmit={e => { e.preventDefault(); run(() => saveInvoicing(v), "Saved."); }}>
      {initial.missing.length > 0 && <p role="alert" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">Still needed before an invoice can be approved: {initial.missing.join(", ")}. Check everything with your accountant, then press Save.</p>}
      <Card>
        <h2 className="pw-h4">Company</h2>
        <div className="mt-4 grid gap-4">
          {input("name", "Company name", 160)}
          {area("address", "Address", 600)}
          <div className="grid gap-4 md:grid-cols-2">{input("city", "City", 50, "City and pincode go to the government with each e-invoice.")}{input("pincode", "Pincode", 6)}</div>
          {input("gstin", "Company GSTIN", 15, "Its first two digits are your state. Deliveries in the same state get CGST + SGST, others IGST.")}
          {area("extra", "More lines under the address (optional)", 400, "For example CIN, phone and email.")}
          {input("signatory", "Text under the signature space", 80)}
        </div>
      </Card>
      <Card>
        <h2 className="pw-h4">Products and shipping</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">{input("hsn", "HSN code of the pouches", 8, "6 or 8 digits. Ask your accountant.")}{input("unit", "Unit", 10, "The GST unit code, for example PCS.")}{input("shippingHsn", "HSN or SAC of shipping", 8, "Empty: the same as the pouches.")}</div>
        <label className="mt-5 flex items-start gap-3 font-bold"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--pw-pink)]" checked={v.shippingTaxed} onChange={e => set("shippingTaxed", e.target.checked)} />The shipping price already has GST inside it</label>
        <p className="meta mt-2">On: the GST is taken out of the shipping price at the rate of the pouches. Off: shipping is invoiced without GST. The GST rate of the pouches is the one the order was charged, from Prices &amp; sizes. The codes are also filled in on waiting drafts that have none. Any other change here counts for new drafts, and for a draft after “Read the order again”.</p>
      </Card>
      <Card>
        <h2 className="pw-h4">Numbers</h2>
        <p className="meta mt-1">Given only when an invoice is approved, one after the other. They start again at 1 on 1 April. {"{fy}"} is the financial year ({initial.fy}).</p>
        <div className="mt-4 grid gap-8 md:grid-cols-2">{numbers("Invoices", "invoiceFormat", "nextInvoice", initial.lastInvoice)}{numbers("Credit notes", "creditFormat", "nextCredit", initial.lastCredit)}</div>
      </Card>
      <Card><h2 className="pw-h4">Bank and terms</h2><div className="mt-4 grid gap-4">{area("bank", "Bank details (optional)", 600)}{area("terms", "Terms (optional)", 1500)}</div></Card>
      <Notice />
      <button className="btn btn-pink justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
