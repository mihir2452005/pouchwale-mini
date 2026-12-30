"use client";

import { useState } from "react";
import { saveProductionSetup } from "@/app/admin/actions";
import { same } from "@/lib/merge";
import { SIZES } from "@/lib/catalog";
import { SETUP_KEYS, SHEET_FIELDS, SHEET_TEXT_MAX, SIZE_KEYS } from "@/lib/po-sheet";
import type { ProductionSetup } from "@/lib/production";
import { LayerInputs } from "./LayerInputs";
import { Card } from "./ui";
import { useSave } from "./useSave";

type View = ProductionSetup & { year: string; nextPo: number; last: number };

/** Admin → Production setup: the layers put on new POs, the next PO number, and whether approvals by phone may be recorded. */
export function ProductionSetupEditor({ initial }: { initial: View }) {
  const [v, setV] = useState(initial);
  // what this form started from, or last saved: a part someone else changes meanwhile is kept
  const [was, setWas] = useState(initial);
  // saved by someone else, or a PO moved the number on: shown at once, except in a part that was typed in
  const revision = JSON.stringify(initial);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) {
    setSeen(revision);
    const pick = (base: View): View => {
      const part = <T,>(typed: T, old: T, now: T, own: T) => (same(typed, old) ? now : own);
      return { ...initial,
        layers: { matte: part(v.layers.matte, was.layers.matte, initial.layers.matte, base.layers.matte), gloss: part(v.layers.gloss, was.layers.gloss, initial.layers.gloss, base.layers.gloss) },
        phoneApproval: part(v.phoneApproval, was.phoneApproval, initial.phoneApproval, base.phoneApproval),
        sheet: part(v.sheet, was.sheet, initial.sheet, base.sheet),
        nextPo: part(v.nextPo, was.nextPo, initial.nextPo, base.nextPo) };
    };
    setV(pick(v)); setWas(pick(was));
  }
  const only = ({ layers, phoneApproval, sheet, nextPo }: View) => ({ layers, phoneApproval, sheet, nextPo });
  const { run, pending, Notice } = useSave();
  return (
    <form className="grid max-w-[900px] gap-6" onSubmit={e => { e.preventDefault(); run(() => saveProductionSetup(only(v), only(was)), "Saved. New POs use this; POs already made keep their values.", () => setWas(v)); }}>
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
        <h2 className="pw-h4">The same on every PO</h2>
        <p className="meta mt-1">Printed on every production order PDF. A box left empty stays empty on the PDF. A single PO can be corrected in Production orders.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {SETUP_KEYS.map(k => (
            <label key={k}><span className="field-label">{SHEET_FIELDS[k].label}</span>
              <input className="field" value={v.sheet.all[k] ?? ""} maxLength={SHEET_TEXT_MAX} onChange={e => setV({ ...v, sheet: { ...v.sheet, all: { ...v.sheet.all, [k]: e.target.value } } })} /></label>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="pw-h4">The same for every pouch of a size</h2>
        <p className="meta mt-1">Fill these once and new POs of that size have them. The cylinder circum comes from the teeth. The weight comes from the width, the meters typed on the PO, and the layer.</p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[460px] text-left">
            <thead><tr><th scope="col"><span className="field-label">Value</span></th>{SIZES.map(s => <th key={s.id} scope="col" className="pl-3"><span className="field-label">{s.name}</span></th>)}</tr></thead>
            <tbody>
              {SIZE_KEYS.map(k => (
                <tr key={k}><th scope="row" className="py-1.5 pr-2 font-bold">{SHEET_FIELDS[k].label}</th>
                  {SIZES.map(s => (
                    <td key={s.id} className="py-1.5 pl-3"><input className="field" value={v.sheet.size[s.id][k] ?? ""} maxLength={SHEET_TEXT_MAX} aria-label={`${SHEET_FIELDS[k].label}, ${s.name}`}
                      onChange={e => setV({ ...v, sheet: { ...v.sheet, size: { ...v.sheet.size, [s.id]: { ...v.sheet.size[s.id], [k]: e.target.value } } } })} /></td>
                  ))}</tr>
              ))}
            </tbody>
          </table>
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
