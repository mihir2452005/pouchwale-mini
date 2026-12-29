"use client";

import { useState } from "react";
import { updateOrder } from "@/app/admin/actions";
import { statusLabel } from "./ui";
import { useSave } from "./useSave";

export function OrderEditor({ id, statuses, initial, revision, canEdit }: {
  id: string; canEdit: boolean;
  /** the ones that can be picked by hand for this order (the server checks again) */
  statuses: readonly string[];
  initial: { status: string; courier: string; awb: string; internalNotes: string };
  /** changes whenever the order is saved (status and last update): the form then shows what the server has */
  revision: string;
}) {
  const [v, setV] = useState({ ...initial, note: "" });
  const [base, setBase] = useState(initial);
  const [seen, setSeen] = useState(revision);
  // another button on the page (approve, ask for changes, cancel) changed the order: show the saved values, keeping the "Order updated." notice when it was this form that saved
  if (seen !== revision) {
    setSeen(revision); setBase(initial);
    // something typed and not saved yet stays; the status is always the saved one
    const keep = (k: "courier" | "awb" | "internalNotes") => (v[k] === base[k] ? initial[k] : v[k]);
    setV({ status: initial.status, courier: keep("courier"), awb: keep("awb"), internalNotes: keep("internalNotes"), note: v.note });
  }
  const { run, pending, Notice } = useSave();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));

  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => updateOrder(id, { ...v, expectedStatus: base.status, was: { courier: base.courier, awb: base.awb, internalNotes: base.internalNotes } }), "Order updated.", () => setV(s => ({ ...s, note: "" }))); }}>
      <fieldset disabled={!canEdit || pending} className="grid gap-4">
        <label><span className="field-label">Status</span>
          <select className="field capitalize" value={v.status} onChange={set("status")}>
            {statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label><span className="field-label">Courier</span><input className="field" value={v.courier} onChange={set("courier")} maxLength={300} /></label>
          <label><span className="field-label">AWB number</span><input className="field" value={v.awb} onChange={set("awb")} maxLength={300} /></label>
        </div>
        <label><span className="field-label">Note for the history (optional)</span>
          <input className="field" value={v.note} onChange={set("note")} maxLength={500} placeholder="For example: customer asked to deliver after Diwali" /></label>
        <label><span className="field-label">Internal notes</span>
          <textarea className="field min-h-[110px]" value={v.internalNotes} onChange={set("internalNotes")} maxLength={5000} />
          <span className="meta mt-1 block">Only the team sees these. They are never sent through the API.</span></label>
      </fieldset>
      <Notice />
      {canEdit ? <button className="btn btn-pink justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
        : <p className="meta">Your role can view orders but not change them.</p>}
    </form>
  );
}
