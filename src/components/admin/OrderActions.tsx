"use client";

import { useState } from "react";
import { Ban, Pencil } from "lucide-react";
import { cancelOrder, updateOrderDetails } from "@/app/admin/actions";
import { useSave } from "./useSave";

type Details = { contactName: string; mobile: string; email: string; address: string; city: string; pincode: string; gstin: string };

/** "Deliver to": shows the customer's details; with permission, "Edit details" opens them as a form. */
export function OrderDetails({ id, initial, canEdit, children }: { id: string; initial: Details; canEdit: boolean; children?: React.ReactNode }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(initial);
  const [was, setWas] = useState(initial);
  const { run, pending, Notice, clear } = useSave();
  const set = (k: keyof Details) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));

  if (!editing) return (
    <>
      <p className="mt-3 font-extrabold">{initial.contactName}</p>
      <p className="font-semibold">{initial.mobile}</p>
      {initial.email && <p className="break-all font-semibold">{initial.email}</p>}
      <p className="mt-2 whitespace-pre-line">{initial.address}</p>
      <p className="font-bold">{initial.city ? `${initial.city} · ` : ""}PIN {initial.pincode}</p>
      {initial.gstin && <p className="mt-2 text-[14px]"><span className="font-extrabold">GST number</span> {initial.gstin}</p>}
      <Notice />
      <div className="mt-3 flex flex-wrap items-center gap-4">
        {canEdit && <button type="button" className="btn btn-outline" onClick={() => { clear(); setV(initial); setWas(initial); setEditing(true); }}>
          <Pencil size={15} strokeWidth={2.4} aria-hidden /> Edit details</button>}
        {children}
      </div>
    </>
  );

  return (
    <form className="mt-4 grid gap-4" onSubmit={e => { e.preventDefault(); run(() => updateOrderDetails(id, { ...v, was }), "Details saved.", () => setEditing(false)); }}>
      <fieldset disabled={pending} className="grid gap-4">
        <label><span className="field-label">Name / brand name</span><input className="field" value={v.contactName} onChange={set("contactName")} maxLength={160} required /></label>
        <label><span className="field-label">Mobile</span><input className="field" value={v.mobile} onChange={set("mobile")} inputMode="numeric" maxLength={10} required />
          <span className="meta mt-1 block">A new number moves this order to that customer. They then see it in Your orders when they sign in with it.</span></label>
        <label><span className="field-label">Email</span><input className="field" type="email" value={v.email} onChange={set("email")} maxLength={200} />
          <span className="meta mt-1 block">From now on the emails about this order go here. To send an earlier one again, use Customer messages.</span></label>
        <label><span className="field-label">Full address</span><textarea className="field min-h-[90px]" value={v.address} onChange={set("address")} maxLength={600} required /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label><span className="field-label">City</span><input className="field" value={v.city} onChange={set("city")} maxLength={120} required /></label>
          <label><span className="field-label">Pincode</span><input className="field" value={v.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={6} required /></label>
        </div>
        <label><span className="field-label">GST number (optional)</span><input className="field uppercase" value={v.gstin} onChange={set("gstin")} maxLength={15} /></label>
      </fieldset>
      <Notice />
      <div className="flex flex-wrap gap-3">
        <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : "Save details"}</button>
        <button type="button" className="btn btn-outline" disabled={pending} onClick={() => { clear(); setEditing(false); }}>Back</button>
      </div>
    </form>
  );
}

/** Cancel with a reason, asked twice so it can't happen by a slip. */
export function CancelOrder({ id, code, paid, total }: { id: string; code: string; paid: boolean; total: string }) {
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const { run, pending, Notice } = useSave();

  return (
    <form className="grid gap-4" onSubmit={e => {
      e.preventDefault();
      if (!sure) { setSure(true); return; }
      run(() => cancelOrder(id, { reason }), "Order cancelled.");
    }}>
      <label><span className="field-label">Why is it cancelled?</span>
        <input className="field" value={reason} onChange={e => { setReason(e.target.value); setSure(false); }} maxLength={500} required minLength={3}
          placeholder="For example: cancelled as you asked on call" disabled={pending} />
        <span className="meta mt-1 block">The customer reads this in the cancellation message, so write it for them.</span></label>
      {paid && <p className="rounded-xl border-2 border-ink bg-pink-tint px-3 py-2 text-[14px] font-bold">
        This order was paid {total}. Cancelling does not send money back: refund it from the Razorpay dashboard.</p>}
      <Notice />
      {sure ? (
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-pink" disabled={pending}><Ban size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Cancelling…" : `Yes, cancel ${code}`}</button>
          <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setSure(false)}>Keep the order</button>
        </div>
      ) : (
        <button className="btn btn-outline justify-self-start"><Ban size={16} strokeWidth={2.4} aria-hidden /> Cancel order</button>
      )}
      <p className="meta">The customer sees “Cancelled” in Your orders. Unpaid extra-payment requests on it are withdrawn. You can reopen it later with Status in Update.</p>
    </form>
  );
}
