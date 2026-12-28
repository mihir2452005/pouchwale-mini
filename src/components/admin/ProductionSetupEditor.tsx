"use client";

import { useState } from "react";
import { saveProductionSetup } from "@/app/admin/actions";
import type { ProductionSetup } from "@/lib/production";
import { LayerInputs } from "./LayerInputs";
import { Card } from "./ui";
import { useSave } from "./useSave";

type View = ProductionSetup & { year: string; nextPo: number; last: number };

/** Admin → Production setup: the layers put on new POs, the next PO number, and whether approvals by phone may be recorded. */
export function ProductionSetupEditor({ initial }: { initial: View }) {
  const [v, setV] = useState(initial);
  // a PO made meanwhile moved the number on: start again from what is saved
  const revision = JSON.stringify(initial);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) { setSeen(revision); setV(initial); }
  const { run, pending, Notice } = useSave();
  return (
    <form className="grid max-w-[900px] gap-6" onSubmit={e => { e.preventDefault(); run(() => saveProductionSetup({ layers: v.layers, phoneApproval: v.phoneApproval, nextPo: v.nextPo }), "Saved. New POs use this; POs already made keep their layers."); }}>
      <Card>
        <h2 className="pw-h4">Layers on new POs</h2>
        <p className="meta mt-1">Filled in by itself from the finish of the pouch. A single PO can be changed in Production orders.</p>
        <div className="mt-5 grid gap-8 md:grid-cols-2">
          {(["matte", "gloss"] as const).map(f => (
            <div key={f}><h3 className="mb-3 text-[18px] font-extrabold">{f === "matte" ? "Matte" : "Gloss"}</h3>
              <LayerInputs name={f} layers={v.layers[f]} onChange={l => setV({ ...v, layers: { ...v.layers, [f]: l } })} /></div>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="pw-h4">PO numbers</h2>
        <label className="mt-4 block max-w-[260px]"><span className="field-label">Next PO number</span>
          <span className="flex items-center gap-2 font-extrabold"><span className="whitespace-nowrap">{v.year}/</span><input className="field" type="number" min={v.last + 1} step={1} required value={v.nextPo || ""} onChange={e => setV({ ...v, nextPo: Number(e.target.value) })} /></span></label>
        <p className="meta mt-2">Counts up by one for every approved variant and starts again at 1 on 1 April.</p>
      </Card>
      <Card>
        <h2 className="pw-h4">Approval</h2>
        <label className="mt-4 flex items-start gap-3 font-bold"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[var(--pw-pink)]" checked={v.phoneApproval} onChange={e => setV({ ...v, phoneApproval: e.target.checked })} />
          Let the team record an approval the customer gave by phone or WhatsApp</label>
        <p className="meta mt-2">Off: only the customer can approve, in Your orders. On: admins who may change orders can also write down a yes, and their name is saved with it.</p>
      </Card>
      <Notice />
      <button className="btn btn-pink justify-self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}
