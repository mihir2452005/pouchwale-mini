"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Eye, EyeOff, Hand, Laptop, MousePointerClick, Redo2, RefreshCw, RotateCcw, Smartphone, Undo2, Upload } from "lucide-react";
import { publishContent, saveVisualEdits } from "@/app/admin/actions";
import { DEVICES, THEME_COLORS, movableLabel, tidyLayout, type Adjust, type Device, type LayoutMap, type Theme, type ThemeKey } from "@/content/layout";
import type { FromShop, Look, Mode, ToShop } from "@/components/visual/protocol";
import { useSave } from "./useSave";

type State = { theme: Theme; layout: LayoutMap; texts: Record<string, string> };
const FRAME: Record<Device, { w: number; h: number }> = { d: { w: 1440, h: 900 }, m: { w: 390, h: 844 } };
/** Switches this browser into preview, where saved drafts show on the shop (the same as Admin → Preview on the shop). */
const previewMode = () => fetch("/admin/preview?to=%2F", { redirect: "manual", credentials: "same-origin", cache: "no-store" }).catch(() => undefined);
const other = (d: Device): Device => (d === "d" ? "m" : "d");
/** Pages of the shop the editor can open (the cart, checkout and policies open over the shop in "Use the shop" mode). */
const PAGES = [{ path: "/", label: "Shop" }, { path: "/account", label: "Your orders" }];
const WEIGHTS = [[0, "As it is"], [400, "Regular"], [500, "Medium"], [600, "Semi-bold"], [700, "Bold"], [800, "Extra bold"], [900, "Black"]] as const;
type Picked = { id: string; label: string; chain: { id: string; label: string }[]; level: number; look: Look | null };

/**
 * Admin → Visual editor: the real shop (preview, with unsaved drafts) in a frame, and a panel beside it.
 * Click a part to pick it; drag it to move, the yellow corner to resize, the blue dot to turn; double-click words to
 * retype them; change the brand colours. Computer and phone layouts are separate. Save keeps a draft (only admins
 * in preview see it); Publish puts it on the live website (admins who may not send to it publish it on this site only).
 */
export default function VisualEditor({ theme, layout, texts, textInfo, drafted, labels, canSendLive }: {
  theme: Theme; layout: LayoutMap; texts: Record<string, string>; textInfo: Record<string, { label: string; long: boolean }>;
  drafted: string[]; labels: Record<string, string>; canSendLive: boolean;
}) {
  const [saved, setSaved] = useState<State>(() => ({ theme, layout, texts }));
  const [state, setState] = useState<State>(saved);
  const [past, setPast] = useState<State[]>([]);
  const [future, setFuture] = useState<State[]>([]);
  const [device, setDevice] = useState<Device>("d");
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [editKeys, setEditKeys] = useState<string[]>([]);
  const [noWords, setNoWords] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"part" | "words" | "colours" | "parts">("part");
  const [mode, setMode] = useState<Mode>("edit");
  const [page, setPage] = useState("/");
  const [search, setSearch] = useState("");
  const shopTexts = useRef<Record<string, string>>(texts);
  const modeRef = useRef<Mode>("edit");
  const [frameKey, setFrameKey] = useState(0);
  const [ready, setReady] = useState(false);
  const [previewOn, setPreviewOn] = useState(false);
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
      if (m.pw === "ready") {
        setIds(m.ids); setNames(n => ({ ...n, ...m.names })); setReady(true);
        shopTexts.current = state.texts;
        post({ pw: "texts", texts: state.texts }); post({ pw: "mode", mode: modeRef.current });
      }
      else if (m.pw === "present") setIds(i => [...new Set([...i, ...m.ids])]);
      else if (m.pw === "select") {
        setSelected(m.id); setEditKeys(m.editKeys); setNoWords(false);
        setPicked(m.id ? { id: m.id, label: m.label, chain: m.chain, level: m.level, look: m.look } : null);
        if (m.id) { setNames(n => ({ ...n, ...Object.fromEntries(m.chain.map(c => [c.id, c.label])) })); setTab("part"); }
      }
      else if (m.pw === "noWords") { setNoWords(true); setTab("part"); }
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

  // words changed here, by undo or on the page: the shop shows them too
  useEffect(() => {
    if (!ready) return;
    for (const [key, value] of Object.entries(state.texts)) if (shopTexts.current[key] !== value) post({ pw: "setText", key, value });
    shopTexts.current = state.texts;
  }, [ready, state.texts, post]);

  useEffect(() => { modeRef.current = mode; if (ready) post({ pw: "mode", mode }); }, [mode, ready, post]);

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
  const openPage = (path: string) => { setPage(path); setSelected(null); setPicked(null); reload(); };
  const switchDevice = (d: Device) => { if (d !== device) { setDevice(d); reload(); } };

  const save = (then?: (sections: string[]) => void) => run(
    () => saveVisualEdits({ theme: state.theme, layout: state.layout, texts: changedTexts,
      was: { theme: saved.theme, layout: saved.layout, texts: Object.fromEntries(Object.keys(changedTexts).map(k => [k, saved.texts[k]])) } }),
    "Draft saved. Only admins in preview see it until you publish.",
    r => {
      setSaved(state);
      setPendingDrafts(d => [...new Set([...d, ...r.sections])]);
      reload(); // words with {days} and the like show filled in again
      then?.(r.sections);
    },
  );

  const publish = () => {
    const doIt = (extra: string[]) => {
      const sections = [...new Set([...pendingDrafts, ...extra])];
      if (!sections.length) return;
      if (!confirm(`Publish ${sections.map(s => labels[s] ?? s).join(", ")}? ${canSendLive ? "Visitors see it within half a minute, also on pages they already have open." : "The live website gets it when someone allowed to presses Send to live website."}`)) return;
      run(() => publishContent(sections), "", () => setPendingDrafts([]));
    };
    if (dirty) save(doIt); else doIt([]);
  };

  const a: Adjust = (selected && state.layout[selected]?.[device]) || {};
  const otherHas = Boolean(selected && state.layout[selected]?.[other(device)]);
  const set = (patch: Adjust) => selected && adjust(selected, device, patch);
  const changedIds = new Set(Object.keys(state.layout));
  const nameOf = (id: string) => names[id] ?? movableLabel(id);
  const allIds = [...new Set([...ids, ...changedIds])].sort((x, y) => nameOf(x).localeCompare(nameOf(y)));
  const { w, h } = FRAME[device];
  const setWords = (key: string, value: string) => commit(s => ({ ...s, texts: { ...s.texts, [key]: value } }));
  const look = picked?.id === selected ? picked?.look ?? null : null;
  const q = search.trim().toLowerCase();
  const wordList = Object.keys(state.texts).filter(k => !q || `${textInfo[k]?.label ?? k} ${state.texts[k]}`.toLowerCase().includes(q));
  const changedWords = Object.keys(changedTexts).length;

  return (
    <>
    <div className="md:hidden">
      <h1 className="pw-h2">Visual editor</h1>
      <p className="mt-3 text-[16px] font-medium leading-[1.5] text-fg2">This screen needs a computer or a tablet: the shop and its tools don&apos;t fit side by side on a phone. On this phone you can change the words in Website content.</p>
      <Link href="/admin/content" className="btn btn-yellow mt-5">Open Website content</Link>
    </div>
    <div className="-mx-4 -my-8 flex h-screen flex-col max-md:hidden md:-mx-8 lg:-mx-10">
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
        <div role="group" aria-label="What a click does" className="flex overflow-hidden rounded-full border-2 border-ink">
          <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")} title="Click picks a part; drag moves it"
            className={`flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-extrabold ${mode === "edit" ? "bg-pink text-white" : "bg-white hover:bg-yellow-tint"}`}>
            <MousePointerClick size={15} aria-hidden /> Edit</button>
          <button type="button" aria-pressed={mode === "use"} onClick={() => setMode("use")} title="Click works as on the shop: open the cart, checkout, the next designer step…"
            className={`flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-extrabold ${mode === "use" ? "bg-pink text-white" : "bg-white hover:bg-yellow-tint"}`}>
            <Hand size={15} aria-hidden /> Use the shop</button>
        </div>
        <label className="flex items-center gap-1.5 text-[13px] font-extrabold">
          <span className="sr-only">Page</span>
          <select className="field !w-auto !py-1.5" value={page} onChange={e => openPage(e.target.value)}>
            {PAGES.map(p => <option key={p.path} value={p.path}>{p.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={undo} disabled={!past.length} aria-label="Undo"><Undo2 size={16} aria-hidden /></button>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={redo} disabled={!future.length} aria-label="Redo"><Redo2 size={16} aria-hidden /></button>
        <button type="button" className="btn btn-outline !px-3 !py-1.5" onClick={reload} aria-label="Reload the preview"><RefreshCw size={16} aria-hidden /></button>
        <span className="ml-auto" />
        {dirty ? <span className="chip !bg-orange !text-white">Unsaved changes</span>
          : pendingDrafts.length ? <span className="chip !bg-yellow">Draft saved, not published</span>
          : <span className="chip !bg-blue-tint">Same as published</span>}
        <button type="button" className="btn btn-yellow" disabled={pending || !dirty} onClick={() => save()}>{pending ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn btn-pink btn-pop" disabled={pending || (!dirty && !pendingDrafts.length)} onClick={publish}><Upload size={16} aria-hidden /> Publish</button>
      </div>
      <div className="px-4 empty:hidden"><Notice /></div>

      <div className="flex min-h-0 flex-1">
        {/* the shop */}
        <div ref={stage} className="relative min-w-0 flex-1 overflow-auto bg-[repeating-conic-gradient(#f3f3f3_0%_25%,#fff_0%_50%)] [background-size:20px_20px] p-2">
          <div style={{ width: w * scale, height: h * scale }} className="mx-auto">
            {previewOn && <iframe key={frameKey} ref={frame} title="Shop preview" src={page}
              style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
              className={`block rounded-lg border-2 bg-white ${mode === "use" ? "border-pink" : "border-ink"}`} />}
          </div>
          {!ready && <p className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded-full border-2 border-ink bg-yellow px-4 py-1.5 text-[13px] font-extrabold">Loading the shop…</p>}
          {ready && mode === "use" && <p className="pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 rounded-full border-2 border-ink bg-pink px-4 py-1.5 text-[13px] font-extrabold text-white">Using the shop: clicks work as for a customer. Switch back to Edit to change what you opened.</p>}
        </div>

        {/* the panel */}
        <aside className="flex w-[360px] shrink-0 flex-col border-l-2 border-ink bg-white">
          <div role="tablist" className="flex border-b-2 border-ink">
            {([["part", "Selected"], ["words", "Words"], ["colours", "Colours"], ["parts", "Changed"]] as const).map(([k, label]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`flex-1 px-1.5 py-2.5 text-[12px] font-extrabold uppercase tracking-[0.03em] ${tab === k ? "bg-yellow" : "hover:bg-yellow-tint"}`}>{label}</button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {tab === "part" && (selected ? (
              <div className="grid gap-4">
                <div>
                  <p className="eyebrow text-pink-shade">{DEVICES[device].label}</p>
                  <p className="text-[17px] font-extrabold">{picked?.id === selected ? picked.label : nameOf(selected)}</p>
                  <p className="meta">Drag it on the page. Yellow corner: size. Blue dot: turn. Arrow keys: 1 px (Shift: 10 px). Double-click words to retype them.</p>
                </div>
                {picked?.id === selected && picked.chain.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-outline !px-3 !py-1.5 text-[13px]" disabled={picked.level >= picked.chain.length - 1}
                      onClick={() => post({ pw: "level", level: picked.level + 1 })}><ChevronUp size={15} aria-hidden /> Bigger part</button>
                    <button type="button" className="btn btn-outline !px-3 !py-1.5 text-[13px]" disabled={picked.level <= 0}
                      onClick={() => post({ pw: "level", level: picked.level - 1 })}><ChevronDown size={15} aria-hidden /> Smaller part</button>
                    <details className="w-full">
                      <summary className="meta cursor-pointer">Everything under the pointer ({picked.chain.length})</summary>
                      <ul className="mt-1 grid gap-0.5">
                        {picked.chain.map((c, i) => (
                          <li key={c.id}><button type="button" onClick={() => post({ pw: "level", level: i })}
                            className={`w-full rounded px-2 py-1 text-left text-[13px] font-bold hover:bg-yellow-tint ${i === picked.level ? "bg-yellow" : ""}`}>{c.label}</button></li>
                        ))}
                      </ul>
                    </details>
                  </div>
                )}
                {editKeys.map(k => state.texts[k] !== undefined && (
                  <label key={k} className="block">
                    <span className="field-label">Words · {textInfo[k]?.label ?? k}</span>
                    <textarea className="field min-h-[64px]" value={state.texts[k]} maxLength={20000} rows={textInfo[k]?.long ? 4 : 2}
                      onChange={e => setWords(k, e.target.value)} />
                  </label>
                ))}
                {editKeys.length > 1 && <p className="meta">The same words are used in more than one place: change the one you mean.</p>}
                {noWords && <p className="meta">No saved words there (it may be a number or a price). Find any words in the Words tab.</p>}
                <div className="grid grid-cols-2 gap-3">
                  <Num label="Across (px)" value={a.x ?? 0} step={1} onChange={x => set({ x })} />
                  <Num label="Up / down (px)" value={a.y ?? 0} step={1} onChange={y => set({ y })} />
                  <Num label="Size (%)" value={Math.round((a.s ?? 1) * 100)} step={5} min={10} max={500} onChange={s => set({ s: s / 100 })} />
                  <Num label="Turn (°)" value={a.r ?? 0} step={1} min={-180} max={180} onChange={r => set({ r })} />
                  <Num label="Text size (px)" value={a.f ?? look?.f ?? 16} step={1} min={6} max={400} onChange={f => set({ f })} />
                  <label className="block">
                    <span className="field-label">Boldness</span>
                    <select className="field" value={a.w ?? 0} onChange={e => set({ w: Number(e.target.value) || undefined })}>
                      {WEIGHTS.map(([v, l]) => <option key={v} value={v}>{l}{!v && look ? ` (${look.w})` : ""}</option>)}
                    </select>
                  </label>
                  <Num label="Corner rounding (px)" value={a.k ?? look?.k ?? 0} step={1} min={0} max={999} onChange={k => set({ k })} />
                  <Num label="Order (slides: 1, 2, 3)" value={a.n ?? 0} step={1} min={-50} max={50} onChange={n => set({ n })} />
                </div>
                <label className="block">
                  <span className="field-label">See-through: {Math.round((1 - (a.o ?? 1)) * 100)}%</span>
                  <input type="range" className="w-full accent-pink" min={0} max={95} step={5} value={Math.round((1 - (a.o ?? 1)) * 100)}
                    onChange={e => set({ o: 1 - Number(e.target.value) / 100 })} />
                </label>
                <ColourPick label="Text colour" value={a.c} onChange={c => set({ c })} />
                <ColourPick label="Background" value={a.b} onChange={b => set({ b })} />
                <button type="button" className="btn btn-outline justify-self-start" onClick={() => set({ h: !a.h })}>
                  {a.h ? <><Eye size={16} aria-hidden /> Show it again</> : <><EyeOff size={16} aria-hidden /> Hide on {DEVICES[device].label.toLowerCase()}</>}
                </button>
                <div className="flex flex-wrap gap-2 border-t-2 border-ink/15 pt-4">
                  <button type="button" className="btn btn-outline" onClick={() => adjust(selected, device, null)}><RotateCcw size={15} aria-hidden /> Reset on {DEVICES[device].label.toLowerCase()}</button>
                  <button type="button" className="btn btn-outline" onClick={() => adjust(selected, other(device), { ...a })}>Copy to {DEVICES[other(device)].label.toLowerCase()}</button>
                </div>
                {otherHas && <p className="meta">This part is also changed on {DEVICES[other(device)].label.toLowerCase()}.</p>}
                <p className="meta">Order: slides and parts side by side change places by number (lower comes first; 0 is where it is now).</p>
              </div>
            ) : (
              <div className="grid gap-3">
                <p className="text-[15px] font-bold">Click any part of the shop to pick it.</p>
                <p className="meta">Anything can be picked: a click takes the main part under the pointer, then Bigger part and Smaller part step out and in. Double-click any words to retype them.</p>
                <p className="meta">To edit the cart, checkout, the next designer step or a policy, switch to <b>Use the shop</b>, open it, then switch back to <b>Edit</b>. Your orders is in the page list at the top.</p>
                {noWords && <p className="meta">No saved words there (it may be a number or a price). Find any words in the Words tab.</p>}
              </div>
            ))}

            {tab === "words" && (
              <div className="grid gap-3">
                <input className="field" type="search" placeholder="Find words or where they are…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Find words" />
                <p className="meta">Every piece of words on the website, {Object.keys(state.texts).length} in all{changedWords ? `, ${changedWords} changed` : ""}. {"{days}"}, {"{minQty}"} and the like fill in on the shop.</p>
                <ul className="grid gap-3">
                  {wordList.slice(0, 80).map(k => (
                    <li key={k}>
                      <label className="block">
                        <span className="field-label">{textInfo[k]?.label ?? k}{changedTexts[k] !== undefined && <span className="chip ml-1 !bg-pink !text-white">changed</span>}</span>
                        <textarea className="field min-h-[44px]" value={state.texts[k]} maxLength={20000} rows={textInfo[k]?.long ? 3 : 1} onChange={e => setWords(k, e.target.value)} />
                      </label>
                    </li>
                  ))}
                </ul>
                {wordList.length > 80 && <p className="meta">{wordList.length - 80} more: type above to find them.</p>}
              </div>
            )}

            {tab === "colours" && (
              <div className="grid gap-4">
                <p className="meta">The brand colours on every page and in every button. Lighter and darker versions follow automatically. To colour one part only, pick it and use its Text colour or Background.</p>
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
                <p className="meta">Main parts of this page, and every part changed anywhere. Click one to pick it.</p>
                <ul className="grid gap-1">
                  {allIds.map(id => (
                    <li key={id}>
                      <button type="button" onClick={() => { setSelected(id); setPicked(null); setEditKeys([]); setTab("part"); post({ pw: "reveal", id }); }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[14px] font-bold hover:bg-yellow-tint ${selected === id ? "bg-yellow" : ""}`}>
                        <span>{nameOf(id)}{!ids.includes(id) && <span className="meta"> (not on this page now)</span>}</span>
                        {changedIds.has(id) && <span className="chip !bg-pink !text-white">changed</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                {changedIds.size > 0 && (
                  <button type="button" className="btn btn-outline justify-self-start"
                    onClick={() => { if (confirm("Put every part back the way it was, on both screens? You can still undo.")) commit(s => ({ ...s, layout: {} })); }}>
                    <RotateCcw size={15} aria-hidden /> Reset all parts</button>
                )}
                <p className="meta">Hidden parts show faintly in the editor so you can pick them again.</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
    </>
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
