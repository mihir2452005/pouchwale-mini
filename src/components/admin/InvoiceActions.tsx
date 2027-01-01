"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, FilePlus, Landmark, Mail, Upload } from "lucide-react";
import type { Result } from "@/app/admin/actions";
import { addIrn, creditInvoice, emailInvoice, makeInvoice, redoInvoice, registerInvoice, setEwayBill } from "@/app/admin/invoice-actions";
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

/** Sends an approved document to the government, when that did not work at once or it is from before the connection. */
export function RegisterNow({ id }: { id: string }) {
  const { run, pending, Notice } = useSave();
  return <div className="mt-4 grid gap-3"><button type="button" className="btn btn-pink justify-self-start" disabled={pending} onClick={() => run(() => registerInvoice(id), "")}><Landmark size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Asking the government…" : "Register with the government"}</button><Notice /></div>;
}

/** The e-invoice number and QR code, from the JSON file of the government portal or the text of the QR code. */
export function IrnForm({ id, version }: { id: string; version: number }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const { run, pending, Notice } = useSave();
  return (
    <form className="mt-4 grid gap-4" onSubmit={e => { e.preventDefault(); run(() => addIrn(id, version, text), ""); }}>
      <label><span className="field-label">JSON file from the e-invoice portal</span>
        <input type="file" accept=".json,application/json" className="field" onChange={async e => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setFile(f.name); } }} />
        {file && <span className="meta mt-1 block">{file} is ready to check.</span>}</label>
      <label><span className="field-label">Or the text of the QR code</span>
        <textarea className="field min-h-[96px]" value={file ? "" : text} placeholder="Scan the QR code with a scanner app and paste all of its text" onChange={e => { setFile(""); setText(e.target.value); }} /></label>
      <button className="btn btn-pink justify-self-start" disabled={pending || !text.trim()}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Checking…" : "Check, save and send"}</button>
      <Notice />
    </form>
  );
}

type OwnDoc = { number: string; date: string; file: File | null };
const emptyOwn: OwnDoc = { number: "", date: "", file: null };

async function uploadOwn(id: string, own: OwnDoc, details: object): Promise<Result<{ id: string; message: string }>> {
  if (!own.file) return { ok: false, error: "Choose the PDF." };
  if (own.file.size > 3 * 1024 * 1024) return { ok: false, error: "The PDF can be up to 3 MB." };
  const r = await fetch(`/api/v1/admin/invoices/${id}`, { method: "POST", body: own.file, headers: { "content-type": "application/pdf", "x-details": encodeURIComponent(JSON.stringify({ ...details, number: own.number, date: own.date })) } });
  const body = await r.json();
  return r.ok ? body : { ok: false, error: body.error?.message ?? "The PDF could not be uploaded. Try again." };
}

function OwnFields({ v, onChange, what }: { v: OwnDoc; onChange: (v: OwnDoc) => void; what: string }) {
  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <label><span className="field-label">{what} number, as on the PDF</span><input className="field uppercase" required maxLength={16} autoComplete="off" value={v.number} onChange={e => onChange({ ...v, number: e.target.value })} /></label>
      <label><span className="field-label">{what} date, as on the PDF</span><input className="field" type="date" required value={v.date} onChange={e => onChange({ ...v, date: e.target.value })} /></label>
    </div>
    <label><span className="field-label">PDF with the IRN and QR code (up to 3 MB)</span><input className="field" type="file" required accept=".pdf,application/pdf" onChange={e => onChange({ ...v, file: e.target.files?.[0] ?? null })} /></label>
  </>;
}

/** The accountant made the invoice in the company's own accounts: its number, date and PDF. `was`: one is uploaded already, and this replaces it. */
export function OwnInvoice({ id, version, total, gstin, email, was }: { id: string; version: number; total: number; gstin: string; email: string | null; was?: { number: string; date: string; what: string } }) {
  const [own, setOwn] = useState<OwnDoc>({ ...emptyOwn, ...(was && { number: was.number, date: was.date }) });
  const [checked, setChecked] = useState(false);
  const { run, pending, Notice } = useSave();
  return (
    <form className="mt-4 grid gap-4" onSubmit={e => { e.preventDefault(); run(() => uploadOwn(id, own, { do: was ? "correct" : "approve", version }), ""); }}>
      <OwnFields v={own} onChange={setOwn} what={was?.what ?? "Invoice"} />
      <label className="flex items-start gap-3 font-bold"><input type="checkbox" required className="mt-0.5 size-5 shrink-0 accent-[var(--pw-pink)]" checked={checked} onChange={e => setChecked(e.target.checked)} />The PDF is for GSTIN {gstin}, its total is {rupees(total)}, and it has the IRN and QR code on it.</label>
      <Notice />
      <button className="btn btn-pink justify-self-start" disabled={pending}><Upload size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Uploading…" : `${was ? "Replace" : "Upload"}${email ? " and send to the customer" : ""}`}</button>
    </form>
  );
}

export function EwayForm({ id, version, value, own }: { id: string; version: number; value: string; own: boolean }) {
  const [no, setNo] = useState(value);
  const { run, pending, Notice } = useSave();
  return (
    <form className="mt-4 grid max-w-[420px] gap-3" onSubmit={e => { e.preventDefault(); run(() => setEwayBill(id, version, no), own ? "Saved." : "Saved. It is printed on the invoice."); }}>
      <label><span className="field-label">E-way bill number</span><input className="field" inputMode="numeric" maxLength={14} value={no} placeholder="12 digits" onChange={e => setNo(e.target.value)} /></label>
      <button className="btn btn-outline justify-self-start" disabled={pending || no === value}>{pending ? "Saving…" : "Save"}</button>
      <Notice />
    </form>
  );
}

export function SendAgain({ id, sent }: { id: string; sent: boolean }) {
  const { run, pending, Notice } = useSave();
  return <div className="mt-4 grid gap-3"><button type="button" className="btn btn-outline justify-self-start" disabled={pending} onClick={() => run(() => emailInvoice(id), "")}><Mail size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Sending…" : sent ? "Send again" : "Send now"}</button><Notice /></div>;
}

/** A credit note against an approved invoice: all of it, some pouches, or an amount. */
export function CreditForm({ id, version, lines, left, irn, own }: { /** the invoice was uploaded, so the credit note is too */ own: boolean; id: string; version: number; lines: TaxLine[]; left: number; /** it needs an e-invoice number of its own */ irn: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState<"all" | "pouches" | "amount">("all");
  const [qty, setQty] = useState(lines.map(() => 0));
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [doc, setDoc] = useState(emptyOwn);
  const { run, pending, Notice } = useSave();
  if (!open) return <button type="button" className="btn btn-outline mt-4" onClick={() => setOpen(true)}>Make a credit note</button>;
  const HOW = { all: `Everything that is left (${rupees(left)})`, pouches: "Some of the pouches", amount: "An amount, for example a price reduction" };
  return (
    <form className="mt-4 grid gap-4" onSubmit={e => {
      e.preventDefault();
      if (!confirm(own ? "Upload this credit note and send it to the customer?" : `Make this credit note? It gets its number${irn ? ", and then needs its e-invoice number (IRN) before it goes to the customer. It" : ", goes to the customer and"} can’t be changed after that.`)) return;
      const input = how === "all" ? { how } : how === "pouches" ? { how, qty } : { how, amount: Math.round(Number(amount) * 100) };
      run(() => (own ? uploadOwn(id, doc, { do: "credit", version, reason, input }) : creditInvoice(id, { version, reason, input })), "", r => router.push(`/admin/invoices/${r.id}`));
    }}>
      <fieldset className="grid gap-2"><legend className="field-label">What is credited?</legend>
        {(["all", "pouches", "amount"] as const).map(k => <label key={k} className="flex items-center gap-3 font-bold"><input type="radio" name="how" className="size-5 accent-[var(--pw-pink)]" checked={how === k} onChange={() => setHow(k)} />{HOW[k]}</label>)}
      </fieldset>
      {how === "pouches" && lines.map((l, i) => (
        <label key={i} className="grid items-center gap-2 rounded-xl border-2 border-ink p-3 sm:grid-cols-[1fr_160px]"><span><span className="block whitespace-pre-line font-bold">{l.description}</span><span className="meta">Left: {l.qty.toLocaleString("en-IN")} {l.unit}</span></span>
          <input className="field" type="number" min={0} max={l.qty} step={1} required value={Number.isNaN(qty[i]) ? "" : qty[i]} onChange={e => { const n = e.target.valueAsNumber; setQty(q => q.map((x, k) => (k === i ? n : x))); }} /></label>
      ))}
      {how === "amount" && <label className="max-w-[260px]"><span className="field-label">Amount in ₹, GST included</span><input className="field" type="number" min={0.01} max={left / 100} step={0.01} required value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <label><span className="field-label">Reason{own ? "" : " (printed on the credit note)"}</span><input className="field" required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></label>
      {own && <><p className="font-semibold">Make this credit note in your own accounts, for the same pouches or amount, then add it here.</p><OwnFields v={doc} onChange={setDoc} what="Credit note" /></>}
      <p className="meta">This does not move any money. Send a refund from the Razorpay dashboard.</p>
      <Notice />
      <div className="flex flex-wrap gap-3"><button className="btn btn-pink" disabled={pending}>{pending ? "Working…" : own ? "Upload the credit note" : "Make the credit note"}</button><button type="button" className="btn btn-outline" disabled={pending} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
