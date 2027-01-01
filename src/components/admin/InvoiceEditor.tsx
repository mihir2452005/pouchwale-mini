"use client";

import { useState } from "react";
import { Check, Landmark, RotateCcw, Undo2 } from "lucide-react";
import { approveInvoice, findBusiness, redoInvoice, saveInvoiceDraft, sendInvoiceBack } from "@/app/admin/invoice-actions";
import { GST_STATES, computeInvoice, rupees, stateName, type InvoiceDraft, type InvoiceStatus } from "@/lib/invoice";
import { OwnInvoice } from "./InvoiceActions";
import { InvoiceLines } from "./InvoiceLines";
import { Card } from "./ui";
import { useSave } from "./useSave";

type Props = {
  id: string; version: number; status: InvoiceStatus; initial: InvoiceDraft; sellerState: string;
  /** what the order comes to, and what the customer has paid */
  charged: number; received: number; paidOnline: boolean; email: string | null; blocked: boolean; canEdit: boolean;
  /** the site registers it with the government itself */
  auto: boolean;
};
type Place = "buyer" | "ship";

function StateSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label><span className="field-label">{label}</span>
      <select className="field" value={value} onChange={e => onChange(e.target.value)}><option value="">Pick the state</option>{GST_STATES.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select></label>
  );
}

/** One draft: the accountant corrects names, addresses, HSN codes and quantities, then approves it or sends it back. */
export function InvoiceEditor({ id, version, status, initial, sellerState, charged, received, paidOnline, email, blocked, canEdit, auto }: Props) {
  const [v, setV] = useState(initial);
  const [back, setBack] = useState<string | null>(null);
  const { run, pending, Notice } = useSave();
  // saved, or changed by someone else: start again from what the server has
  const [seen, setSeen] = useState(version);
  if (seen !== version) { setSeen(version); setV(initial); setBack(null); }
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const { lines, totals } = computeInvoice(v, sellerState || v.placeOfSupply, charged);
  const gap = totals.total - received;
  const byHand = !!v.buyer.gstin && !auto;
  const place = (k: Place, patch: Partial<InvoiceDraft["buyer"]>) => setV(d => ({ ...d, [k]: { ...d[k], ...patch } }));
  const line = (i: number, patch: Partial<InvoiceDraft["lines"][number]>) => setV(d => ({ ...d, lines: d.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));
  const party = (k: Place) => (
    <div className="grid content-start gap-3">
      <h2 className="pw-h4">{k === "buyer" ? "Bill to" : "Deliver to"}</h2>
      <label><span className="field-label">{k === "buyer" ? "Business or customer name" : "Name"}</span><input className="field" maxLength={160} value={v[k].name} onChange={e => place(k, { name: e.target.value })} /></label>
      {k === "buyer" && <label><span className="field-label">GSTIN (empty: not registered)</span><input className="field uppercase" maxLength={15} value={v.buyer.gstin} onChange={e => place("buyer", { gstin: e.target.value.toUpperCase().trim() })} /></label>}
      {k === "buyer" && auto && v.buyer.gstin && <button type="button" className="btn btn-outline justify-self-start" onClick={() => run(() => findBusiness(v.buyer.gstin), "", r => place("buyer", r.party))}><Landmark size={16} strokeWidth={2.4} aria-hidden /> Fill in from the GST records</button>}
      <label><span className="field-label">Address</span><textarea className="field min-h-[84px]" maxLength={600} value={v[k].address} onChange={e => place(k, { address: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="field-label">City</span><input className="field" maxLength={120} value={v[k].city} onChange={e => place(k, { city: e.target.value })} /></label>
        <label><span className="field-label">Pincode</span><input className="field" maxLength={10} inputMode="numeric" value={v[k].pincode} onChange={e => place(k, { pincode: e.target.value })} /></label>
      </div>
      <StateSelect label="State" value={v[k].state} onChange={state => place(k, { state })} />
    </div>
  );
  return (<>
    <form className="grid grid-cols-[minmax(0,1fr)] gap-6" onSubmit={e => { e.preventDefault(); run(() => saveInvoiceDraft(id, { version, buyer: v.buyer, ship: v.ship, placeOfSupply: v.placeOfSupply, lines: v.lines.map(l => ({ description: l.description, hsn: l.hsn, unit: l.unit, qty: l.qty })) }), "Saved."); }}>
      <fieldset disabled={!canEdit || pending} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
        <Card><div className="grid gap-8 lg:grid-cols-2">{party("buyer")}{party("ship")}</div>
          <div className="mt-6 grid gap-3 border-t-2 border-ink pt-5 lg:max-w-[50%]">
            <StateSelect label="Place of supply" value={v.placeOfSupply} onChange={placeOfSupply => setV(d => ({ ...d, placeOfSupply }))} />
            <p className="meta">{!v.placeOfSupply ? "Usually the state the goods are delivered to." : !sellerState ? "The company GSTIN is not set yet, so CGST + SGST is shown." : v.placeOfSupply === sellerState ? "Same state as the company: CGST + SGST." : `From ${stateName(sellerState)} to another state: IGST.`}</p>
          </div>
        </Card>
        <Card>
          <h2 className="pw-h4">What is invoiced</h2>
          <p className="meta mt-1">Prices and GST rates come from the order. Correct the quantity if more or fewer pouches were made; 0 leaves a line out.</p>
          <ul className="mt-4 grid gap-4">
            {v.lines.map((l, i) => (
              <li key={i} className="grid gap-3 rounded-xl border-2 border-ink p-4 md:grid-cols-[1fr_120px_130px_90px]">
                <label><span className="field-label">Description</span><textarea className="field min-h-[72px]" maxLength={500} value={l.description} onChange={e => line(i, { description: e.target.value })} /></label>
                <label><span className="field-label">HSN code</span><input className="field" inputMode="numeric" maxLength={8} value={l.hsn} onChange={e => line(i, { hsn: e.target.value.replace(/\D/g, "") })} /></label>
                <label><span className="field-label">Quantity</span><input className="field" type="number" min={0} step={1} required value={Number.isNaN(l.qty) ? "" : l.qty} onChange={e => line(i, { qty: e.target.valueAsNumber })} />{l.qty !== l.baseQty && <span className="meta mt-1 block">On the order: {l.baseQty.toLocaleString("en-IN")}</span>}</label>
                <label><span className="field-label">Unit</span><input className="field uppercase" maxLength={10} value={l.unit} onChange={e => line(i, { unit: e.target.value.toUpperCase() })} /></label>
              </li>
            ))}
          </ul>
          <InvoiceLines lines={lines} totals={totals} />
          <p className={`mt-4 rounded-xl border-2 border-ink px-4 py-3 text-[15px] font-bold ${gap ? "bg-yellow-tint" : "bg-blue-tint"}`}>
            Paid online: {rupees(received)}. {!gap ? "It matches the invoice." : gap > 0 ? `${rupees(gap)} is still to be collected.${paidOnline ? " The team can ask for it on the order." : ""}` : `The customer paid ${rupees(-gap)} more than this invoice.`}
          </p>
        </Card>
      </fieldset>
      <Notice />
      {canEdit && (back === null ? (
        <div className="flex flex-wrap gap-3">
          {dirty && <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : "Save corrections"}</button>}
          {!dirty && status === "draft" && !byHand && (
            <button type="button" className="btn btn-pink" disabled={pending || blocked} onClick={() => {
              if (confirm(`Approve this invoice of ${rupees(totals.total)}? It gets its number${v.buyer.gstin ? ", is registered with the government" : ""}${email ? ` and goes to ${email}` : ""}. It can’t be changed after that.`)) run(() => approveInvoice(id, version), "");
            }}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Working…" : email ? "Approve and send" : "Approve"}</button>
          )}
          {!dirty && status === "draft" && <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setBack("")}><Undo2 size={16} strokeWidth={2.4} aria-hidden /> Send back</button>}
          <button type="button" className="btn btn-outline" disabled={pending} onClick={() => { if (confirm("Make the draft again from the order? Corrections made here are lost.")) run(() => redoInvoice(id), ""); }}><RotateCcw size={16} strokeWidth={2.4} aria-hidden /> Read the order again</button>
          {dirty && <p className="w-full text-[15px] font-bold">Save the corrections before you {byHand ? "upload the invoice" : "approve"}.</p>}
        </div>
      ) : (
        <Card>
          <label><span className="field-label">What should the team correct on the order?</span><textarea className="field min-h-[84px]" maxLength={500} value={back} onChange={e => setBack(e.target.value)} /></label>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="btn btn-pink" disabled={pending || back.trim().length < 3} onClick={() => run(() => sendInvoiceBack(id, version, back), "Sent back to the team.")}>Send back</button>
            <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setBack(null)}>Cancel</button>
          </div>
        </Card>
      ))}
    </form>
    {canEdit && byHand && !dirty && status === "draft" && !blocked && back === null && (
      <Card>
        <h2 className="pw-h4">Upload your GST invoice</h2>
        <ol className="ml-5 mt-3 grid list-decimal gap-1 font-semibold">
          <li>Make the e-invoice in your own accounts, with the customer, quantity and amounts above and your own invoice number.</li>
          <li>Save it as a PDF, with its IRN and QR code.</li>
          <li>Add it here. The website {email ? `emails it to ${email} and` : "has no email address for this customer, but"} shows it in Your orders.</li>
        </ol>
        <OwnInvoice key={version} id={id} version={version} total={totals.total} gstin={v.buyer.gstin} email={email} />
      </Card>
    )}
  </>);
}
