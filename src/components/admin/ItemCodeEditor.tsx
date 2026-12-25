"use client";

import { useRef, useState } from "react";
import { saveItemCodes } from "@/app/admin/actions";
import { CODE_DETAILS, DEFAULT_ITEM_CODE, MAX_DIGITS, SAMPLE_DESIGN, itemCodeProblem, makeItemCode, type ItemCodeFormat } from "@/lib/item-code";
import { useSave } from "./useSave";

/** Admin → Item codes: the format, with the next codes shown while typing. */
export function ItemCodeEditor({ initial, now }: { initial: ItemCodeFormat; now: string }) {
  const [v, setV] = useState(initial);
  // an order that came in meanwhile moved the next number on: start again from what is saved
  const revision = JSON.stringify(initial);
  const [seen, setSeen] = useState(revision);
  if (seen !== revision) { setSeen(revision); setV(initial); }
  const box = useRef<HTMLInputElement>(null);
  const { run, pending, Notice } = useSave();
  const problem = itemCodeProblem(v);
  const changed = JSON.stringify(v) !== revision;

  /** Puts {detail} where the cursor is. */
  const insert = (key: string) => {
    const el = box.current, text = `{${key}}`;
    const from = el?.selectionStart ?? v.format.length, end = el?.selectionEnd ?? from;
    setV(s => ({ ...s, format: s.format.slice(0, from) + text + s.format.slice(end) }));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length); });
  };

  return (
    <form className="grid gap-5" onSubmit={e => { e.preventDefault(); run(() => saveItemCodes(v), "Saved. New orders use this format."); }}>
      <label className="grid gap-1"><span className="field-label">Format</span>
        <input ref={box} className="field font-bold" value={v.format} maxLength={60} spellCheck={false} autoComplete="off" onChange={e => setV({ ...v, format: e.target.value })} /></label>
      <div>
        <p className="field-label">Add a detail</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {Object.entries(CODE_DETAILS).map(([k, label]) => (
            <button key={k} type="button" className="rounded-full border-2 border-ink bg-white px-3 py-1 text-[14px] font-bold hover:bg-yellow-tint" onClick={() => insert(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label><span className="field-label">Digits in the number</span>
          <select className="field" value={v.digits} onChange={e => setV({ ...v, digits: Number(e.target.value) })}>
            {Array.from({ length: MAX_DIGITS }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} ({"1".padStart(n, "0")})</option>)}
          </select></label>
        <label><span className="field-label">Next number</span>
          <input className="field" type="number" min={1} max={99999999} step={1} value={v.next || ""} onChange={e => setV({ ...v, next: Math.floor(Number(e.target.value)) })} /></label>
      </div>
      <div className="rounded-xl border-2 border-ink bg-blue-tint p-4" aria-live="polite">
        <p className="field-label">The next order with 2 variants gets</p>
        {problem ? <p role="alert" className="mt-1 text-[15px] font-bold">{problem}</p>
          : <p className="mt-1 text-[20px] font-extrabold [overflow-wrap:anywhere]">{[0, 1].map(i => <span key={i} className="mr-4 inline-block">{makeItemCode(v, v.next + i, SAMPLE_DESIGN, new Date(now))}</span>)}</p>}
        <p className="meta mt-1">Shown for a Stand-Up pouch, Medium, Matte. Codes already given to orders never change.</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-pink" disabled={pending || !!problem || !changed}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" className="link-line font-bold" onClick={() => setV({ ...DEFAULT_ITEM_CODE, next: v.next })}>Put back the original format</button>
        <Notice />
      </div>
    </form>
  );
}
