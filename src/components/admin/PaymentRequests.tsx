"use client";

import { useState, useSyncExternalStore } from "react";
import { Copy, MessageCircle, Send } from "lucide-react";
import { cancelPaymentRequest, createPaymentRequest } from "@/app/admin/actions";
import { inr, paymentState } from "@/lib/catalog";
import { fmtDateTime, Status } from "./ui";
import { useSave } from "./useSave";

const noop = () => () => {};
type Req = { id: string; code: string; amount: number; reason: string; extraPieces: number | null; status: string; paidAt: Date | string | null; razorpayPaymentId: string | null; refunded: number; createdAt: Date | string };

/**
 * "Ask the customer to pay": an amount and what it's for (e.g. 200 extra pouches made within the ±allowance).
 * The customer sees it under the person button on the shop (Your orders) and pays it there with Razorpay.
 * The link and the WhatsApp message only point them there; payment always happens after they sign in by OTP.
 */
export function PaymentRequests({ orderId, orderCode, mobile, name, perPieceWithGst, requests, canEdit, cancelled }: {
  orderId: string; orderCode: string; mobile: string; name: string; perPieceWithGst: number;
  requests: Req[]; canEdit: boolean; cancelled: boolean;
}) {
  const [pieces, setPieces] = useState("");
  const [rupees, setRupees] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const origin = useSyncExternalStore(noop, () => window.location.origin, () => "");
  const [copied, setCopied] = useState(false);
  const { run, pending, Notice } = useSave();

  // extra pieces → suggested amount (same price per piece as the order, GST included) until the admin types an amount
  const onPieces = (v: string) => {
    const n = v.replace(/\D/g, "").slice(0, 7);
    setPieces(n);
    if (!touched) setRupees(n ? String(Math.round((Number(n) * perPieceWithGst) / 100)) : "");
    if (!reason || /^\d+ extra pouches/.test(reason)) setReason(n ? `${Number(n).toLocaleString("en-IN")} extra pouches (order ${orderCode})` : "");
  };

  const link = `${origin}/account`;
  const open = requests.filter(r => r.status === "open");
  const message = (amount: number, why: string) =>
    `Hello ${name.split(/\s+/)[0]}, a payment of ${inr(amount)} is due on your PouchWale Mini order ${orderCode}: ${why}. `
    + `Pay securely here (sign in with this mobile number and OTP): ${link}`;
  const last = open[0];

  const submit = () => run(async () => {
    const amount = Math.round(Number(rupees) * 100);
    return createPaymentRequest(orderId, { amount: Number.isFinite(amount) ? amount : 0, reason, extraPieces: pieces ? Number(pieces) : null });
  }, "Payment request created. The customer can pay it in Your orders.", () => { setPieces(""); setRupees(""); setReason(""); setTouched(false); });

  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ } };

  return (
    <div className="grid gap-5">
      {requests.length > 0 && (
        <ul className="grid gap-3">
          {requests.map(r => (
            <li key={r.id} className="rounded-xl border-2 border-ink p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-extrabold">{r.reason}</p>
                  <p className="meta">{r.code} · asked {fmtDateTime(r.createdAt)}{r.extraPieces ? ` · ${r.extraPieces.toLocaleString("en-IN")} pouches` : ""}</p>
                  {r.refunded > 0 && <p className="meta">Refunded {inr(r.refunded)}</p>}
                  {r.paidAt && <p className="meta">Paid {fmtDateTime(r.paidAt)}{r.razorpayPaymentId ? <> · <code>{r.razorpayPaymentId}</code></> : null}</p>}
                </div>
                <div className="text-right">
                  <p className="font-extrabold tabular-nums">{inr(r.amount)}</p>
                  <Status value={r.status === "open" ? "waiting" : r.status === "paid" ? paymentState({ paid: true, amount: r.amount, refunded: r.refunded }) : r.status} />
                </div>
              </div>
              {r.status === "open" && canEdit && (
                <button type="button" className="link-line mt-2 text-[14px] font-bold" disabled={pending}
                  onClick={() => { if (confirm(`Withdraw the request for ${inr(r.amount)}? The customer won't be able to pay it any more.`)) run(() => cancelPaymentRequest(r.id), "Request withdrawn."); }}>
                  Withdraw
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {last && origin && (
        <div className="grid gap-2 rounded-xl border-2 border-ink bg-yellow-tint p-3">
          <p className="text-[14px] font-extrabold">Send the customer the link</p>
          <code className="break-all text-[13px]">{link}</code>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline !py-2 text-[13px]" onClick={() => copy(message(last.amount, last.reason))}>
              <Copy size={15} strokeWidth={2.4} aria-hidden /> {copied ? "Copied" : "Copy message"}
            </button>
            <a className="btn btn-ink !py-2 text-[13px]" target="_blank" rel="noopener noreferrer"
              href={`https://wa.me/91${mobile}?text=${encodeURIComponent(message(last.amount, last.reason))}`}>
              <MessageCircle size={15} strokeWidth={2.4} aria-hidden /> WhatsApp
            </a>
          </div>
          <p className="meta">The customer also sees it as soon as they sign in to Your orders (the person button) with +91 {mobile}.</p>
        </div>
      )}

      {canEdit && !cancelled ? (
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); submit(); }}>
          <fieldset disabled={pending} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label><span className="field-label">Extra pouches (optional)</span>
                <input className="field tabular-nums" inputMode="numeric" value={pieces} onChange={e => onPieces(e.target.value)} placeholder="200" /></label>
              <label><span className="field-label">Amount, ₹ with GST</span>
                <input className="field tabular-nums" inputMode="decimal" value={rupees} required
                  onChange={e => { setTouched(true); setRupees(e.target.value.replace(/[^\d.]/g, "").slice(0, 10)); }} placeholder="0" /></label>
            </div>
            <label><span className="field-label">What it’s for (the customer sees this)</span>
              <input className="field" value={reason} onChange={e => setReason(e.target.value)} maxLength={300} required placeholder="200 extra pouches" /></label>
            {pieces && !touched && <p className="meta">Suggested from the order’s price: {inr(Math.round(Number(pieces) * perPieceWithGst))} ({inr(perPieceWithGst)} a pouch with GST). Change it if needed.</p>}
          </fieldset>
          <Notice />
          <button className="btn btn-pink justify-self-start" disabled={pending || !rupees || !reason.trim()}>
            <Send size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Creating…" : "Ask the customer to pay"}
          </button>
        </form>
      ) : (
        <><Notice />{!canEdit && <p className="meta">Your role can view orders but not ask for payments.</p>}</>
      )}
    </div>
  );
}
