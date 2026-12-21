"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, Globe, Laptop, Redo2, RefreshCw, RotateCcw, Smartphone, Undo2, Upload } from "lucide-react";
import { publishContent, saveVisualEdits } from "@/app/admin/actions";
import { DEVICES, MOVABLE, THEME_COLORS, movableLabel, tidyLayout, type Adjust, type Device, type LayoutMap, type Theme, type ThemeKey } from "@/content/layout";
import type { FromShop, ToShop } from "@/components/visual/protocol";
import { useSave } from "./useSave";

type State = { theme: Theme; layout: LayoutMap; texts: Record<string, string> };
const FRAME: Record<Device, { w: number; h: number }> = { d: { w: 1440, h: 900 }, m: { w: 390, h: 844 } };
/** Switches this browser into preview, where saved drafts show on the shop (the same as Admin → Preview on the shop). */
const previewMode = () => fetch("/admin/preview?to=%2F", { redirect: "manual", credentials: "same-origin", cache: "no-store" }).catch(() => undefined);
const other = (d: Device): Device => (d === "d" ? "m" : "d");

/**
 * Admin → Visual editor: the real shop (preview, with unsaved drafts) in a frame, and a panel beside it.
 * Click a part to pick it; drag it to move, the yellow corner to resize, the blue dot to turn; double-click words to
 * retype them; change the brand colours. Computer and phone layouts are separate. Save keeps a draft (only admins
 * in preview see it); Publish makes it this site's live version; Live website → Send puts it on the public shop.
 */
export default function VisualEditor({ theme, layout, texts, drafted, labels, canSendLive }: {
  theme: Theme; layout: LayoutMap; texts: Record<string, string>; drafted: string[]; labels: Record<string, string>; canSendLive: boolean;
}) {
  const [saved, setSaved] = useState<State>(() => ({ theme, layout, texts }));
  const [state, setState] = useState<State>(saved);
  const [past, setPast] = useState<State[]>([]);
  const [future, setFuture] = useState<State[]>([]);
  const [device, setDevice] = useState<Device>("d");
  const [selected, setSelected] = useState<string | null>(null);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [tab, setTab] = useState<"part" | "colours" | "parts">("part");
  const [frameKey, setFrameKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [previewOn, setPreviewOn] = useState(false);
  const [published, setPublished] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<string[]>(drafted);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const { run, pending, Notice } = useSave();

  const dirty = JSON.stringify(state) !== JSON.stringify(saved);
  const changedTexts = useMemo(() => Object.fromEntries(Object.entries(state.texts).filter(([k, v]) => saved.texts[k] !== v)), [state.texts, saved.texts]);

  /** Every change goes through here, so Undo can step back. */
  const commit = useCallback((fn: (s: State) => State) => {
    setState(s => {
      const next = fn(s);
      if (JSON.stringify(next) === JSON.stringify(s)) return s;
      setPast(p => [...p.slice(-99), s]);
      setFuture([]);
      return next;
    });
  }, []);
  const undo = useCallback(() => setPast(p => {
    if (!p.length) return p;
    const prev = p[p.length - 1];
    setState(s => { setFuture(f => [s, ...f]); return prev; });
    return p.slice(0, -1);
  }), []);
  const redo = useCallback(() => setFuture(f => {
    if (!f.length) return f;
    const [next, ...rest] = f;
    setState(s => { setPast(p => [...p, s]); return next; });
    return rest;
  }), []);

  const post = useCallback((m: ToShop) => frame.current?.contentWindow?.postMessage(m, location.origin), []);
  const adjust = useCallback((id: string, dev: Device, patch: Adjust | null) => commit(s => {
    const per = { ...s.layout[id] };
    if (patch === null) delete per[dev]; else per[dev] = { ...per[dev], ...patch };
    return { ...s, layout: tidyLayout({ ...s.layout, [id]: per }) };
  }), [commit]);

  // messages from the shop in the frame
  useEffect(() => {
    const on = (e: MessageEvent<FromShop>) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow || !e.data || typeof e.data !== "object") return;
      const m = e.data;
      if (m.pw === "ready") { setIds(m.ids); setReady(true); post({ pw: "texts", texts: state.texts }); }
      else if (m.pw === "select") { setSelected(m.id); setEditKey(m.editKey); if (m.id) setTab("part"); }
      else if (m.pw === "adjust") adjust(m.id, m.device, m.patch);
      else if (m.pw === "text") commit(s => ({ ...s, texts: { ...s.texts, [m.key]: m.value } }));
      else if (m.pw === "undo") undo();
      else if (m.pw === "redo") redo();
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [adjust, commit, post, redo, state.texts, undo]);

  // the shop always shows the editor's current state
  useEffect(() => {
    if (ready) post({ pw: "state", theme: state.theme, layout: state.layout, selected });
  }, [ready, state.theme, state.layout, selected, post]);

  // switch this browser into preview (unsaved drafts show) first, then load the shop straight into the frame
  useEffect(() => {
    let live = true;
    previewMode().finally(() => { if (live) setPreviewOn(true); });
    return () => { live = false; };
  }, []);

  // the frame is drawn at a real screen size and scaled to fit the space
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => {
      const { w, h } = FRAME[device];
      setScale(Math.min(1, (el.clientWidth - 16) / w, device === "m" ? (el.clientHeight - 16) / h : Infinity));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [device]);

  // keyboard: undo and redo work here too
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [undo, redo]);

  // leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // preview is switched on again before every reload, in case it was switched off meanwhile (Exit preview, another tab)
  const reload = () => { setReady(false); previewMode().finally(() => setFrameKey(k => k + 1)); };
  const switchDevice = (d: Device) => { if (d !== device) { setDevice(d); reload(); } };

  const save = (then?: (sections: string[]) => void) => run(
    () => saveVisualEdits({ theme: state.theme, layout: state.layout, texts: changedTexts }),
    "Draft saved. Only admins in preview see it until you publish.",
    r => {
      setSaved(state);
      setPendingDrafts(d => [...new Set([...d, ...r.sections])]);
      setPublished(false);
      reload(); // words with {days} and the like show filled in again
      then?.(r.sections);
    },
  );

  const publish = () => {
    const doIt = (extra: string[]) => {
      const sections = [...new Set([...pendingDrafts, ...extra])];
      if (!sections.length) return;
      if (!confirm(`Publish ${sections.map(s => labels[s] ?? s).join(", ")}? This site shows it straight away; the public shop gets it when you send it from Live website.`)) return;
      run(() => publishContent(sections), "Published on this site.", () => { setPendingDrafts([]); setPublished(true); });
    };
    if (dirty) save(doIt); else doIt([]);
  };

  const a: Adjust = (selected && state.layout[selected]?.[device]) || {};
  const otherHas = Boolean(selected && state.layout[selected]?.[other(device)]);
  const set = (patch: Adjust) => selected && adjust(selected, device, patch);
  const changedIds = new Set(Object.keys(state.layout));
  const allIds = [...new Set([...ids, ...changedIds])].sort((x, y) => movableLabel(x).localeCompare(movableLabel(y)));
  const { w, h } = FRAME[device];

  return (
    <div className="-mx-4 -my-8 flex h-[calc(100vh)] flex-col md:-mx-8 lg:-mx-10">
      {/* top bar */}
      <div className="flex flex-wrap items-center gap-2 border-b-2 border-ink bg-white px-4 py-3">
        <h1 className="pw-h4 mr-2">Visual editor</h1>
        <div role="group" aria-label="Screen" className="flex overflow-hidden rounded-full border-2 border-ink">
          {(["d", "m"] as Device[]).map(d => (
            <button key={d} type="button" aria-pressed={device === d} onClick={() => switchDevice(d)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-extrabold ${device === d ? "bg-ink text-white" : "bg-white hover:bg-yellow-tint"}`}>
              {d === "d" ? <Laptop size={15} aria-hidden /> : <Smartphone size={15} aria-hidden />} {DEVICES[d].label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={undo} disabled={!past.length} aria-label="Undo"><Undo2 size={16} aria-hidden /></button>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={redo} disabled={!future.length} aria-label="Redo"><Redo2 size={16} aria-hidden /></button>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={reload} aria-label="Reload the preview"><RefreshCw size={16} aria-hidden /></button>
        <span className="ml-auto" />
        {dirty ? <span className="chip !bg-orange !text-white">Unsaved changes</span>
          : pendingDrafts.length ? <span className="chip !bg-yellow">Draft saved, not published</span>
          : <span className="chip !bg-blue-tint">Same as published</span>}
        <button type="button" className="btn btn-yellow" disabled={pending || !dirty} onClick={() => save()}>{pending ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn btn-pink btn-pop" disabled={pending || (!dirty && !pendingDrafts.length)} onClick={publish}><Upload size={16} aria-hidden /> Publish</button>
        {published && canSendLive && <Link href="/admin/live" className="btn btn-outline"><Globe size={16} aria-hidden /> Send to live website</Link>}
      </div>
      <div className="px-4 empty:hidden"><Notice /></div>

      <div className="flex min-h-0 flex-1">
        {/* the shop */}
        <div ref={stage} className="relative min-w-0 flex-1 overflow-auto bg-[repeating-conic-gradient(#f3f3f3_0%_25%,#fff_0%_50%)] [background-size:20px_20px] p-2">
          <div style={{ width: w * scale, height: h * scale }} className="mx-auto">
            {previewOn && <iframe key={frameKey} ref={frame} title="Shop preview" src="/"
              style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
              className="block rounded-lg border-2 border-ink bg-white" />}
          </div>
          {!ready && <p className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded-full border-2 border-ink bg-yellow px-4 py-1.5 text-[13px] font-extrabold">Loading the shop…</p>}
        </div>

        {/* the panel */}
        <aside className="flex w-[340px] shrink-0 flex-col border-l-2 border-ink bg-white">
          <div role="tablist" className="flex border-b-2 border-ink">
            {([["part", "Selected"], ["colours", "Colours"], ["parts", "All parts"]] as const).map(([k, label]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`flex-1 px-2 py-2.5 text-[13px] font-extrabold uppercase tracking-[0.03em] ${tab === k ? "bg-yellow" : "hover:bg-yellow-tint"}`}>{label}</button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {tab === "part" && (selected ? (
              <div className="grid gap-4">
                <div>
                  <p className="eyebrow text-pink-shade">{DEVICES[device].label}</p>
                  <p className="text-[17px] font-extrabold">{movableLabel(selected)}</p>
                  <p className="meta">Drag it on the page. Yellow corner: size. Blue dot: turn. Arrow keys: 1 px (Shift: 10 px). Shift while dragging: straight lines and 15° steps.</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Num label="Across (px)" value={a.x ?? 0} step={1} onChange={x => set({ x })} />
                  <Num label="Up / down (px)" value={a.y ?? 0} step={1} onChange={y => set({ y })} />
                  <Num label="Size (%)" value={Math.round((a.s ?? 1) * 100)} step={5} min={10} max={500} onChange={s => set({ s: s / 100 })} />
                  <Num label="Turn (°)" value={a.r ?? 0} step={1} min={-180} max={180} onChange={r => set({ r })} />
                </div>
                <ColourPick label="Text colour" value={a.c} onChange={c => set({ c })} />
                <ColourPick label="Background" value={a.b} onChange={b => set({ b })} />
                <button type="button" className="btn btn-outline justify-self-start" onClick={() => set({ h: !a.h })}>
                  {a.h ? <><Eye size={16} aria-hidden /> Show it again</> : <><EyeOff size={16} aria-hidden /> Hide on {DEVICES[device].label.toLowerCase()}</>}
                </button>
                {editKey && state.texts[editKey] !== undefined && (
                  <label className="block">
                    <span className="field-label">Words</span>
                    <textarea className="field min-h-[80px]" value={state.texts[editKey]} maxLength={5000}
                      onChange={e => { const value = e.target.value; commit(s => ({ ...s, texts: { ...s.texts, [editKey]: value } })); post({ pw: "setText", key: editKey, value }); }} />
                    <span className="meta">Or double-click the words on the page. {"{days}"}, {"{minQty}"} and the like fill in after saving.</span>
                  </label>
                )}
                <div className="flex flex-wrap gap-2 border-t-2 border-ink/15 pt-4">
                  <button type="button" className="btn btn-outline" onClick={() => adjust(selected, device, null)}><RotateCcw size={15} aria-hidden /> Reset on {DEVICES[device].label.toLowerCase()}</button>
                  <button type="button" className="btn btn-outline" onClick={() => adjust(selected, other(device), { ...a })}>Copy to {DEVICES[other(device)].label.toLowerCase()}</button>
                </div>
                {otherHas && <p className="meta">This part is also changed on {DEVICES[other(device)].label.toLowerCase()}.</p>}
              </div>
            ) : (
              <div className="grid gap-3">
                <p className="text-[15px] font-bold">Click any part of the shop to pick it.</p>
                <p className="meta">Parts you can move have a dashed blue outline when you point at them. Computer and phone layouts are kept apart: switch screens at the top. Scroll the preview to reach slides 2 and 3.</p>
              </div>
            ))}

            {tab === "colours" && (
              <div className="grid gap-4">
                <p className="meta">The brand colours on every page and in every button. Lighter and darker versions follow automatically.</p>
                {(Object.keys(THEME_COLORS) as ThemeKey[]).map(k => (
                  <ColourPick key={k} label={THEME_COLORS[k].label} value={state.theme[k]} fallback={THEME_COLORS[k].def}
                    onChange={c => commit(s => ({ ...s, theme: { ...s.theme, [k]: c ?? THEME_COLORS[k].def } }))} />
                ))}
                <button type="button" className="btn btn-outline justify-self-start"
                  onClick={() => commit(s => ({ ...s, theme: Object.fromEntries(Object.entries(THEME_COLORS).map(([k, c]) => [k, c.def])) as Theme }))}>
                  <RotateCcw size={15} aria-hidden /> All original colours</button>
              </div>
            )}

            {tab === "parts" && (
              <div className="grid gap-3">
                <ul className="grid gap-1">
                  {allIds.map(id => (
                    <li key={id}>
                      <button type="button" onClick={() => { setSelected(id); setEditKey(null); setTab("part"); post({ pw: "reveal", id }); }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[14px] font-bold hover:bg-yellow-tint ${selected === id ? "bg-yellow" : ""}`}>
                        <span>{movableLabel(id)}{!ids.includes(id) && <span className="meta"> (not on this screen)</span>}</span>
                        {changedIds.has(id) && <span className="chip !bg-pink !text-white">changed</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                {changedIds.size > 0 && (
                  <button type="button" className="btn btn-outline justify-self-start"
                    onClick={() => { if (confirm("Put every part back where it was, on both screens? You can still undo.")) commit(s => ({ ...s, layout: {} })); }}>
                    <RotateCcw size={15} aria-hidden /> Reset all parts</button>
                )}
                <p className="meta">{Object.keys(MOVABLE).length} parts can be moved. Hidden parts show faintly here so you can pick them again.</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

/** A number box that commits on every change. */
function Num({ label, value, onChange, step, min, max }: { label: string; value: number; onChange: (v: number) => void; step: number; min?: number; max?: number }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input type="number" className="field" value={value} step={step} min={min} max={max}
        onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.min(max ?? 3000, Math.max(min ?? -3000, v))); }} />
    </label>
  );
}

/** Colour picker with the hex code; empty = the part's own colour (or the built-in colour). */
function ColourPick({ label, value, onChange, fallback }: { label: string; value?: string; onChange: (v: string | undefined) => void; fallback?: string }) {
  // what is being typed into the code box, until it is a whole #rrggbb or the box is left
  const [typing, setTyping] = useState<string | null>(null);
  const hex = typing ?? value ?? "";
  const shown = value ?? fallback ?? "#ffffff";
  return (
    <div>
      <span className="field-label">{label}</span>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={label} value={shown.toLowerCase()} onChange={e => onChange(e.target.value)}
          className="h-10 w-12 cursor-pointer rounded-lg border-2 border-ink bg-white p-0.5" />
        <input className="field !py-2 font-mono uppercase" value={hex} placeholder={fallback ?? "Own colour"} maxLength={7} aria-label={`${label} code`}
          onBlur={() => setTyping(null)}
          onChange={e => { const v = e.target.value.trim(); setTyping(v); if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v); }} />
        {value && (fallback ? value.toLowerCase() !== fallback.toLowerCase() : true) && (
          <button type="button" className="link-action text-[13px]" onClick={() => onChange(undefined)}>Reset</button>
        )}
      </div>
    </div>
  );
}
