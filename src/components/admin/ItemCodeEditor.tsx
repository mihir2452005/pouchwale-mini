"use client";

import { useRef } from "react";
import { saveItemCodes, saveOrderCodes } from "@/app/admin/actions";
import { CODE_DETAILS, DEFAULT_ITEM_CODE, MAX_DIGITS, SAMPLE_DESIGN, itemCodeProblem, makeItemCode, type ItemCodeFormat } from "@/lib/item-code";
import { DEFAULT_CODES, ORDER_CODE_DETAILS, codeProblem, makeCode, type CodeKind } from "@/lib/order-code";
import { useForm } from "./useForm";
import { useSave } from "./useSave";

type Parts = {
  initial: ItemCodeFormat; details: Record<string, string>; original: ItemCodeFormat; save: typeof saveItemCodes;
  problemOf: (v: ItemCodeFormat) => string | null; /** the codes that come next, for the preview */ nextCodes: (v: ItemCodeFormat) => string[];
  previewTitle: string; previewNote: string;
};

/** Admin → Codes: one format, with the next codes shown while typing. */
function CodeForm({ initial, details, original, save, problemOf, nextCodes, previewTitle, previewNote }: Parts) {
  const { v, setV, was, saved, dirty: changed } = useForm(initial);
  const box = useRef<HTMLInputElement>(null);
  const { run, pending, Notice } = useSave();
  const problem = problemOf(v);

  /** Puts {detail} where the cursor is. */
  const insert = (key: string) => {
    const el = box.current, text = `{${key}}`;
    const from = el?.selectionStart ?? v.format.length, end = el?.selectionEnd ?? from;
    setV(s => ({ ...s, format: s.format.slice(0, from) + text + s.format.slice(end) }));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length); });
  };

  return (
    <form className="grid gap-5" onSubmit={e => { e.preventDefault(); run(() => save(v, was), "Saved. New codes use this format.", () => saved(v)); }}>
      <label className="grid gap-1"><span className="field-label">Format</span>
        <input ref={box} className="field font-bold" value={v.format} maxLength={60} spellCheck={false} autoComplete="off" onChange={e => setV({ ...v, format: e.target.value })} /></label>
      <div>
        <p className="field-label">Add a detail</p>
        <div className="mt-1 flex flex-wrap gap-2">
          {Object.entries(details).map(([k, label]) => (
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
        <p className="field-label">{previewTitle}</p>
        {problem ? <p role="alert" className="mt-1 text-[15px] font-bold">{problem}</p>
          : <p className="mt-1 text-[20px] font-extrabold [overflow-wrap:anywhere]">{nextCodes(v).map(c => <span key={c} className="mr-4 inline-block">{c}</span>)}</p>}
        <p className="meta mt-1">{previewNote}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-pink" disabled={pending || !!problem || !changed}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" className="link-line font-bold" onClick={() => setV({ ...original, next: v.next })}>Put back the original format</button>
        <Notice />
      </div>
    </form>
  );
}

export function ItemCodeEditor({ initial, now }: { initial: ItemCodeFormat; now: string }) {
  return <CodeForm initial={initial} details={CODE_DETAILS} original={DEFAULT_ITEM_CODE} save={saveItemCodes} problemOf={itemCodeProblem}
    nextCodes={v => [0, 1].map(i => makeItemCode(v, v.next + i, SAMPLE_DESIGN, new Date(now)))}
    previewTitle="The next order with 2 variants gets" previewNote="Shown for a Stand-Up pouch, Medium, Matte. Codes already given to orders never change." />;
}

/** The order number, or the sample kit number. */
export function OrderCodeEditor({ kind, initial, now }: { kind: CodeKind; initial: ItemCodeFormat; now: string }) {
  return <CodeForm initial={initial} details={ORDER_CODE_DETAILS} original={DEFAULT_CODES[kind]} save={(v, was) => saveOrderCodes(kind, v, was)} problemOf={codeProblem}
    nextCodes={v => [0, 1].map(i => makeCode(v, v.next + i, new Date(now)))}
    previewTitle={kind === "order" ? "The next 2 orders get" : "The next 2 sample kits get"} previewNote="Codes already given never change." />;
}
