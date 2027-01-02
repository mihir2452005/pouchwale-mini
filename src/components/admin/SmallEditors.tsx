"use client";

import { useState } from "react";
import { signOutCustomer, updateCustomer, updateLead } from "@/app/admin/actions";
import { statusLabel } from "./ui";
import { useSave } from "./useSave";

/**
 * The fields of a form, and what each was opened with ("base"), so the server can tell what was changed here from what a
 * colleague saved meanwhile. When the screen shows newer data, untouched fields follow it; typed ones stay, with their old base.
 */
function useFields<T extends Record<string, string>>(initial: T) {
  const [v, setV] = useState(initial);
  const [base, setBase] = useState(initial);
  const [seen, setSeen] = useState(JSON.stringify(initial));
  if (seen !== JSON.stringify(initial)) {
    setSeen(JSON.stringify(initial));
    const follow = Object.fromEntries(Object.entries(initial).filter(([k, now]) => v[k] === base[k] || v[k] === now));
    setV({ ...v, ...follow });
    setBase({ ...base, ...follow });
  }
  return { v, setV, base };
}

export function CustomerEditor({ id, initial, canEdit }: { id: string; canEdit: boolean; initial: { name: string; email: string; notes: string } }) {
  const { v, setV, base } = useFields(initial);
  const { run, pending, Notice } = useSave();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(s => ({ ...s, [k]: e.target.value }));
  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => updateCustomer(id, { ...v, was: base })); }}>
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
export function LeadEditor({ id, statuses, initial, canEdit }: { id: string; statuses: readonly string[]; canEdit: boolean; initial: { status: string; internalNotes: string; courier: string; awb: string } }) {
  const { v, setV, base } = useFields(initial);
  const { run, pending, Notice } = useSave();
  if (!canEdit) return <p className="meta">{initial.internalNotes || "No notes."}</p>;
  return (
    <form className="grid gap-2" onSubmit={e => { e.preventDefault(); run(() => updateLead(id, { ...v, was: base })); }}>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`st-${id}`}>Status</label>
        <select id={`st-${id}`} className="field !w-auto !py-2 capitalize" value={v.status} onChange={e => setV(s => ({ ...s, status: e.target.value }))}>
          {statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <button className="btn btn-ink !py-2" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
      {v.status === "sent" && <>
        <label><span className="field-label">Courier name</span><input className="field !py-2" value={v.courier} onChange={e => setV(s => ({ ...s, courier: e.target.value.replace(/[^\p{L} ]/gu, "") }))} maxLength={300} placeholder="Letters only" required /></label>
        <label><span className="field-label">Tracking number</span><input className="field !py-2" value={v.awb} onChange={e => setV(s => ({ ...s, awb: e.target.value }))} maxLength={300} required /></label>
        <p className="meta">Both are needed. Saving emails them to the customer.</p>
      </>}
      <label className="sr-only" htmlFor={`nt-${id}`}>Internal notes</label>
      <textarea id={`nt-${id}`} className="field min-h-[64px] !py-2 text-[14px]" placeholder="Notes for the team" value={v.internalNotes}
        onChange={e => setV(s => ({ ...s, internalNotes: e.target.value }))} maxLength={5000} />
      <Notice />
    </form>
  );
}

/** The customer's open logins on Your orders, with one button that ends them all. */
export function CustomerLogins({ id, sessions, canEdit }: {
  id: string; canEdit: boolean;
  sessions: { id: string; createdAt: string; lastSeenAt: string; ip: string | null; device: string }[];
}) {
  const [sure, setSure] = useState(false);
  const { run, pending, Notice } = useSave();
  return (
    <div className="grid gap-4">
      {sessions.length ? (
        <ul className="grid gap-2">{sessions.map(s => (
          <li key={s.id} className="rounded-xl border-2 border-ink p-3 text-[14px]">
            <span className="font-extrabold">{s.device}</span>
            <span className="meta block">Signed in {s.createdAt} · last used {s.lastSeenAt}{s.ip ? ` · IP ${s.ip}` : ""}</span>
          </li>))}</ul>
      ) : <p className="meta">Not signed in anywhere.</p>}
      <Notice />
      {canEdit && sessions.length > 0 && (sure ? (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-pink" disabled={pending}
            onClick={() => run(() => signOutCustomer(id), "Signed out everywhere.", () => setSure(false))}>
            {pending ? "Signing out…" : `Yes, sign out ${sessions.length === 1 ? "this login" : `all ${sessions.length}`}`}</button>
          <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setSure(false)}>Keep them</button>
        </div>
      ) : (
        <button type="button" className="btn btn-outline justify-self-start" onClick={() => setSure(true)}>Sign out everywhere</button>
      ))}
      <p className="meta">Signing out ends their Your orders login on every phone and computer at once. They can sign in again with an OTP to their mobile.</p>
    </div>
  );
}
