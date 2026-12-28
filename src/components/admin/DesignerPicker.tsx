"use client";

import { useState } from "react";
import { giveToDesigner } from "@/app/admin/actions";
import { useSave } from "./useSave";

export type DesignerChoice = { id: string; name: string; designerOnly: boolean };

export function DesignerSelect({ designers, value, onChange, label }: { designers: DesignerChoice[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <label className="block"><span className="field-label">{label}</span>
      <select className="field" value={value} onChange={e => onChange(e.target.value)} required>
        <option value="" disabled>Choose a designer</option>
        {designers.map(d => <option key={d.id} value={d.id}>{d.name}{d.designerOnly ? "" : " (not only a designer)"}</option>)}
      </select></label>
  );
}

/** The designer of an order whose artwork was already sent on, for the artwork manager to choose or change. */
export function DesignerPicker({ orderId, designers, current }: { orderId: string; designers: DesignerChoice[]; current: { id: string; name: string; active: boolean } | null }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const { run, pending, Notice } = useSave();
  const needed = !current?.active;
  return (
    <div className={`grid gap-3 rounded-xl border-2 border-ink px-4 py-3 ${needed ? "bg-pink-tint" : "bg-white"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p><span className="font-extrabold">Designer:</span> {current ? `${current.name}${current.active ? "" : " (can’t design any more)"}` : "not chosen yet. Choose one so they can see this order."}</p>
        {!open && !needed && <button type="button" className="link-action text-[14px]" onClick={() => setOpen(true)}>Change designer</button>}
      </div>
      {(open || needed) && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); run(() => giveToDesigner(orderId, to), "", () => { setOpen(false); setTo(""); }); }}>
          <div className="min-w-[200px] flex-1"><DesignerSelect designers={designers.filter(d => d.id !== current?.id)} value={to} onChange={setTo} label="Give this order to" /></div>
          <button className="btn btn-pink" disabled={pending || !to}>{pending ? "Saving…" : "Save"}</button>
          {open && <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button>}
          <p className="meta basis-full">They see the files, the notes and the earlier chat messages, and get an email.</p>
        </form>
      )}
      <Notice />
    </div>
  );
}
