"use client";

import { useState } from "react";
import { savePoSheet, takePoSetup } from "@/app/admin/actions";
import { SHEET_FIELDS, SHEET_GROUPS, SHEET_KEYS, SHEET_TEXT_MAX, sheetValues, type SheetKey, type SheetText } from "@/lib/po-sheet";
import type { Layer } from "@/lib/production";
import { LayerInputs } from "./LayerInputs";
import type { useSave } from "./useSave";

export type PoSheetProps = { jobId: string; layers: Layer[]; base: SheetText; typed: SheetText };

/** Every box of one PO's PDF: filled in by itself where the system knows it, and any of them can be typed over. */
export function PoSheetForm({ jobId, layers, base, typed, onClose, save: { run, pending } }: PoSheetProps & { onClose: () => void; /** the caller shows its message, which stays when this form closes */ save: ReturnType<typeof useSave> }) {
  // what this form started from: what someone else changes meanwhile is kept
  const [was] = useState({ layers, typed });
  const [v, setV] = useState(was);
  const { auto, value } = sheetValues(base, v.typed, v.layers);
  const set = (k: SheetKey, text?: string) => {
    const next = { ...v.typed };
    // the same as it was by itself: not a correction
    if (text === undefined || text === (auto[k] ?? "")) delete next[k]; else next[k] = text;
    setV({ ...v, typed: next });
  };
  const mine = SHEET_KEYS.filter(k => v.typed[k] !== undefined).length, empty = SHEET_KEYS.filter(k => !value[k]).length;
  const byItself = SHEET_KEYS.filter(k => v.typed[k] === undefined && value[k]).length;
  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); run(() => savePoSheet(jobId, v, was), "Saved. Open the PDF again to print it.", onClose); }}>
      <div>
        <h3 className="pw-h4">Values on the PDF</h3>
        <p className="meta mt-1" aria-live="polite">{byItself} filled in by themselves, {mine} typed by hand, {empty} empty. Type over any box to correct it on this PO only.</p>
      </div>
      <fieldset>
        <legend className="mb-3 text-[18px] font-extrabold">Layers</legend>
        <LayerInputs layers={v.layers} onChange={l => setV({ ...v, layers: l })} name="this PO" />
      </fieldset>
      {Object.entries(SHEET_GROUPS).map(([group, fields]) => (
        <fieldset key={group}>
          <legend className="mb-3 text-[18px] font-extrabold">{group}</legend>
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
            {(Object.keys(fields) as SheetKey[]).map(k => {
              const { label, long } = SHEET_FIELDS[k], changed = v.typed[k] !== undefined, id = `${jobId}-${k}`;
              const input = { id, className: `field ${changed ? "!bg-yellow-tint" : ""}`, value: value[k], maxLength: SHEET_TEXT_MAX, "aria-describedby": `${id}-from` };
              return (
                <div key={k} className={long ? "sm:col-span-2" : ""}>
                  <label className="field-label" htmlFor={id}>{label}</label>
                  {long ? <textarea {...input} rows={2} onChange={e => set(k, e.target.value)} /> : <input {...input} onChange={e => set(k, e.target.value)} />}
                  <p id={`${id}-from`} className="meta mt-1 text-[13px]">
                    {changed ? <>Typed by hand. <button type="button" className="font-bold underline" onClick={() => set(k)}>{auto[k] ? `Back to ${auto[k]!.slice(0, 40)}` : "Clear"}<span className="sr-only"> for {label}</span></button></>
                      : value[k] ? "Automatic" : "Empty: write it in"}
                  </p>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="meta">The PO number and the item code are given by the system and can’t be changed here.</p>
      <div className="flex flex-wrap gap-3">
        <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : "Save values"}</button>
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-outline" disabled={pending} onClick={() => {
          if (confirm("Take the layers and the fixed values again from Production setup? What was saved by hand in the other boxes stays. Anything typed now and not saved is lost.")) run(() => takePoSetup(jobId), "Now the same as Production setup.", onClose);
        }}>Use today’s Production setup</button>
      </div>
    </form>
  );
}
