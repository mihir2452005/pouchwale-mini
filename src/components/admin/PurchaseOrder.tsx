"use client";

import { useState } from "react";
import { giveItemCodes, savePurchaseOrder } from "@/app/admin/actions";
import { fmtDateTime } from "./ui";
import { useSave } from "./useSave";

type Po = { number: string; date: string; note: string; savedAt: Date | null; savedBy: string | null };

/** The PO of one order: its number, date and a note. One PO covers every item code of the order. */
export function PurchaseOrderForm({ orderId, po, canEdit, cancelled, today }: { orderId: string; po: Po; canEdit: boolean; cancelled: boolean; today: string }) {
  const start = { number: po.number, date: po.date || today, note: po.note };
  const [v, setV] = useState(start);
  // saved here or by someone else meanwhile: show what the server has
  const revision = `${po.number}|${po.date}|${po.note}`;
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) { setSeen(revision); setV(start); }
  const { run, pending, Notice } = useSave();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));
  const save = (next: typeof v, done: string) => run(() => savePurchaseOrder(orderId, { ...next, before: po.number }), done);

  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); save(v, "PO saved."); }}>
      {po.number
        ? <p className="rounded-xl border-2 border-ink bg-blue-tint px-4 py-3 text-[15px]"><span className="font-extrabold">{po.number}</span>{po.savedAt && <> · entered {fmtDateTime(po.savedAt)}{po.savedBy ? ` by ${po.savedBy}` : ""}</>}</p>
        : <p className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">{cancelled ? "This order is cancelled, so it needs no PO." : "No PO entered yet."}</p>}
      {canEdit && !cancelled && (
        <>
          <fieldset disabled={pending} className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label><span className="field-label">PO number</span><input className="field" required value={v.number} onChange={set("number")} maxLength={60} autoComplete="off" placeholder="PO-1024" /></label>
              <label><span className="field-label">PO date</span><input className="field" type="date" required value={v.date} onChange={set("date")} /></label>
            </div>
            <label><span className="field-label">Note (optional)</span><input className="field" value={v.note} onChange={set("note")} maxLength={500} placeholder="For example the supplier’s name" /></label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-4">
            <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : po.number ? "Save changes" : "Save PO"}</button>
            {po.number && (
              <button type="button" className="link-line font-bold" disabled={pending}
                onClick={() => { if (confirm(`Remove PO ${po.number} from this order? The order goes back to “PO to make”.`)) save({ number: "", date: "", note: "" }, "PO removed."); }}>Remove PO</button>
            )}
          </div>
        </>
      )}
      {!canEdit && <p className="meta">Your role can see the PO but not change it.</p>}
      <Notice />
    </form>
  );
}

/** For orders from before item codes existed. */
export function GiveItemCodes({ orderId }: { orderId: string }) {
  const { run, pending, Notice } = useSave();
  return (
    <div className="mt-4 grid justify-items-start gap-3">
      <button type="button" className="btn btn-outline" disabled={pending} onClick={() => run(() => giveItemCodes(orderId), "Item codes given.")}>{pending ? "Giving codes…" : "Give item codes"}</button>
      <Notice />
    </div>
  );
}
