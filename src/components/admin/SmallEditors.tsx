"use client";

import { useState } from "react";
import { updateCustomer, updateLead } from "@/app/admin/actions";
import { statusLabel } from "./ui";
import { useSave } from "./useSave";

export function CustomerEditor({ id, initial, canEdit }: { id: string; canEdit: boolean; initial: { name: string; email: string; notes: string } }) {
  const [v, setV] = useState(initial);
  const { run, pending, Notice } = useSave();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));
  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => updateCustomer(id, v)); }}>
      <fieldset disabled={!canEdit || pending} className="grid gap-4">
        <label><span className="field-label">Name</span><input className="field" value={v.name} onChange={set("name")} maxLength={160} /></label>
        <label><span className="field-label">Email</span><input className="field" type="email" value={v.email} onChange={set("email")} maxLength={200} /></label>
        <label><span className="field-label">Internal notes</span><textarea className="field min-h-[110px]" value={v.notes} onChange={set("notes")} maxLength={5000} /></label>
      </fieldset>
      <Notice />
      {canEdit ? <button className="btn btn-pink justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</button> : <p className="meta">Your role can view customers but not change them.</p>}
    </form>
  );
}

/** Inline status + notes for one sample kit request or call-back. */
export function LeadEditor({ id, statuses, initial, canEdit }: { id: string; statuses: readonly string[]; canEdit: boolean; initial: { status: string; internalNotes: string } }) {
  const [v, setV] = useState(initial);
  const { run, pending, Notice } = useSave();
  if (!canEdit) return <p className="meta">{initial.internalNotes || "No notes."}</p>;
  return (
    <form className="grid gap-2" onSubmit={e => { e.preventDefault(); run(() => updateLead(id, v)); }}>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`st-${id}`}>Status</label>
        <select id={`st-${id}`} className="field !w-auto !py-2 capitalize" value={v.status} onChange={e => setV(s => ({ ...s, status: e.target.value }))}>
          {statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <button className="btn btn-ink !py-2" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
      <label className="sr-only" htmlFor={`nt-${id}`}>Internal notes</label>
      <textarea id={`nt-${id}`} className="field min-h-[64px] !py-2 text-[14px]" placeholder="Notes for the team" value={v.internalNotes}
        onChange={e => setV(s => ({ ...s, internalNotes: e.target.value }))} maxLength={5000} />
      <Notice />
    </form>
  );
}
