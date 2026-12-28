"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FilePlus, Mail } from "lucide-react";
import { creditInvoice, emailInvoice, makeInvoice, redoInvoice } from "@/app/admin/invoice-actions";
import { rupees, type TaxLine } from "@/lib/invoice";
import { useSave } from "./useSave";

/** Makes the draft by hand, for an order that has none. */
export function MakeInvoice({ orderId, stay = false }: { orderId: string; stay?: boolean }) {
  const router = useRouter();
  const { run, pending, Notice } = useSave();
  return (
    <div className="grid justify-items-start gap-2">
      <button type="button" className="btn btn-outline" disabled={pending} onClick={() => run(() => makeInvoice(orderId), "Draft made.", r => { if (!stay) router.push(`/admin/invoices/${r.id}`); })}><FilePlus size={16} strokeWidth={2.4} aria-hidden /> Make the draft invoice</button>
      <Notice />
    </div>
  );
}

/** The team corrected an order whose invoice was sent back. */
export function InvoiceAgain({ id }: { id: string }) {
  const { run, pending, Notice } = useSave();
  return <div className="mt-4 grid gap-3"><button type="button" className="btn btn-pink justify-self-start" disabled={pending} onClick={() => run(() => redoInvoice(id), "")}>Send to the accountant again</button><Notice /></div>;
}

export function SendAgain({ id, sent }: { id: string; sent: boolean }) {
  const { run, pending, Notice } = useSave();
  return <div className="mt-4 grid gap-3"><button type="button" className="btn btn-outline justify-self-start" disabled={pending} onClick={() => run(() => emailInvoice(id), "")}><Mail size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Sending…" : sent ? "Send again" : "Send now"}</button><Notice /></div>;
}

/** A credit note against an approved invoice: all of it, some pouches, or an amount. */
export function CreditForm({ id, version, lines, left }: { id: string; version: number; lines: TaxLine[]; left: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState<"all" | "pouches" | "amount">("all");
  const [qty, setQty] = useState(lines.map(() => 0));
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const { run, pending, Notice } = useSave();
  if (!open) return <button type="button" className="btn btn-outline mt-4" onClick={() => setOpen(true)}>Make a credit note</button>;
  const HOW = { all: `Everything that is left (${rupees(left)})`, pouches: "Some of the pouches", amount: "An amount, for example a price reduction" };
  return (
    <form className="mt-4 grid gap-4" onSubmit={e => {
      e.preventDefault();
      if (!confirm("Make this credit note? It gets its number, goes to the customer and can’t be changed after that.")) return;
      const input = how === "all" ? { how } : how === "pouches" ? { how, qty } : { how, amount: Math.round(Number(amount) * 100) };
      run(() => creditInvoice(id, { version, reason, input }), "", r => router.push(`/admin/invoices/${r.id}`));
    }}>
      <fieldset className="grid gap-2"><legend className="field-label">What is credited?</legend>
        {(["all", "pouches", "amount"] as const).map(k => <label key={k} className="flex items-center gap-3 font-bold"><input type="radio" name="how" className="size-5 accent-[var(--pw-pink)]" checked={how === k} onChange={() => setHow(k)} />{HOW[k]}</label>)}
      </fieldset>
      {how === "pouches" && lines.map((l, i) => (
        <label key={i} className="grid items-center gap-2 rounded-xl border-2 border-ink p-3 sm:grid-cols-[1fr_160px]"><span><span className="block whitespace-pre-line font-bold">{l.description}</span><span className="meta">Left: {l.qty.toLocaleString("en-IN")} {l.unit}</span></span>
          <input className="field" type="number" min={0} max={l.qty} step={1} required value={Number.isNaN(qty[i]) ? "" : qty[i]} onChange={e => { const n = e.target.valueAsNumber; setQty(q => q.map((x, k) => (k === i ? n : x))); }} /></label>
      ))}
      {how === "amount" && <label className="max-w-[260px]"><span className="field-label">Amount in ₹, GST included</span><input className="field" type="number" min={0.01} max={left / 100} step={0.01} required value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <label><span className="field-label">Reason (printed on the credit note)</span><input className="field" required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <p className="meta">This does not move any money. Send a refund from the Razorpay dashboard.</p>
      <Notice />
      <div className="flex flex-wrap gap-3"><button className="btn btn-pink" disabled={pending}>{pending ? "Working…" : "Make the credit note"}</button><button type="button" className="btn btn-outline" disabled={pending} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
