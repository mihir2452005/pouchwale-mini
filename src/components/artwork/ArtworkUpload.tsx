"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, CircleAlert, CircleCheck, FileUp, Upload, X } from "lucide-react";
import PouchView from "@/components/three/PouchView";
import { cutArtwork, readArtwork, type Artwork, type CutOptions } from "@/lib/artwork";
import { PRODUCTS, type Config } from "@/lib/catalog";
import { useContent, useFill, useRules } from "@/content/SiteProvider";
import { finishArtworkUpload, getArtworkState, startArtworkUpload } from "@/app/artwork-actions";
import type { ArtworkDesign, ArtworkState } from "@/server/artwork";

type Side = "front" | "back";
/** A file the customer picked: read in the browser for the 3D preview (nothing is sent until they press Send). */
type Picked = { file: File; art: Artwork | null };
type Look = Partial<Pick<Config, "product" | "finish" | "size">>;

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const PLACED = { scale: 1, x: 0, y: 0 };

/**
 * The artwork box for one paid order: on the thank-you screen right after checkout, and on the order in Your orders.
 * The customer picks one file (front and back together) or two (front, then back), sees them on the 3D pouch, and
 * sends them. Files go up in 4 MB pieces with a progress bar. After that it shows what was received, what the team
 * asked to change, or that the artwork is approved. Wording: Admin → Website content → Artwork upload.
 *
 * `pass` comes with an order placed from this browser; a signed-in customer's orders come with `initial` instead.
 */
export default function ArtworkUpload({ code, pass, initial, look }: { code: string; pass?: string; initial?: ArtworkState; look?: Look }) {
  const { artwork: t, messages: m } = useContent();
  const fill = useFill();
  const { artworkMaxMb } = useRules();
  const [state, setState] = useState<ArtworkState | null>(initial ?? null);
  const [loadError, setLoadError] = useState("");
  // the design whose files are being picked (null = none open)
  const [active, setActive] = useState<number | null>(null);
  // a design's files are being sent: the other designs' buttons wait, so the upload can't be closed halfway
  const [busy, setBusy] = useState(false);

  // an order placed from this browser: ask the server how its artwork stands
  useEffect(() => {
    if (initial || !pass) return;
    let gone = false;
    getArtworkState(code, pass).then(r => { if (!gone) { if (r.ok) setState(r.state); else setLoadError(r.error); } })
      .catch(() => { if (!gone) setLoadError(m.artworkLoadFailed); }); // never "Reading your file…" for ever
    return () => { gone = true; };
  }, [code, pass, initial, m.artworkLoadFailed]);

  const box = (children: React.ReactNode, tone = "bg-white") => (
    <section aria-labelledby={`art-${code}`} className={`rounded-[20px] border-[3px] border-ink ${tone} p-5 shadow-pw-lg md:p-8`}>{children}</section>
  );
  const heading = <h2 id={`art-${code}`} className="pw-h3">{t.title}</h2>;

  // the live website keeps no orders, so there is nothing to attach a file to: say where to send it
  if (!pass && !initial) return box(<>{heading}<p className="mt-3 max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{fill(t.noUpload, { id: code })}</p></>, "bg-yellow-tint");
  if (!state) return box(<>{heading}<p className="meta mt-3" role="status">{loadError || t.reading}</p></>);

  // orders saved before designs existed come without them: one design with every file
  const designs: ArtworkDesign[] = state.designs?.length ? state.designs : [{
    slot: 1, label: "", variant: 1, of: 1, product: look?.product ?? "standup", finish: look?.finish ?? "matte", size: look?.size ?? "m",
    files: state.files, receivedAt: state.receivedAt,
  }];
  const many = designs.length > 1;
  const complete = state.complete ?? state.files.length > 0;
  // the design to pick files for: the one chosen, else the first still missing, else (one design, changes asked) that one
  const firstMissing = designs.find(d => !d.files.length)?.slot ?? null;
  const open = state.canUpload && !state.approvedAt ? active ?? firstMissing ?? (state.feedback && !many ? 1 : null) : null;
  const left = designs.filter(d => !d.files.length).length;

  if (state.approvedAt) {
    return box(<>
      <p className="flex items-center gap-2 pw-h3"><CircleCheck size={26} strokeWidth={2.6} aria-hidden className="shrink-0 text-pink" />{t.approvedTitle}</p>
      <p className="mt-3 text-[16px] font-semibold">{fill(t.approvedBody, { date: fmtDay(state.approvedAt) })}</p>
      {designList()}
    </>);
  }
  if (state.waitingForPayment) return box(<>{heading}<p className="mt-3 max-w-[60ch] text-[16px] font-semibold">{fill(m.artworkNotYet)}</p></>);


  if (complete && !state.feedback && open === null) {
    return box(<>
      <p className="flex items-center gap-2 pw-h3"><CircleCheck size={26} strokeWidth={2.6} aria-hidden className="shrink-0 text-pink" />{t.sentTitle}</p>
      <p className="mt-3 max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{fill(t.sentBody)}</p>
      {designList()}
    </>, "bg-yellow-tint");
  }

  return box(<>
    {state.feedback ? (
      <div role="alert" className="mb-6 rounded-xl border-2 border-ink bg-pink-tint p-4">
        <p className="text-[18px] font-extrabold">{t.changesTitle}</p>
        <p className="mt-1 whitespace-pre-line font-semibold">{fill(t.changesBody, { note: state.feedback })}</p>
      </div>
    ) : null}
    {heading}
    <p className="mt-3 max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{many ? fill(t.leadMany, { n: designs.length }) : fill(t.lead)}</p>
    {many && left > 0 && <p className="chip mt-4 !bg-orange-tint">{fill(t.left, { left, total: designs.length })}</p>}
    {designList()}
  </>);

  /**
   * Every design: its files (or that none came yet), with the picker opened under the one being uploaded.
   * Called as a plain function, not rendered as <DesignList />: a component declared in here would be a new type on
   * every render, and React would remount it, wiping the picked files and the upload in progress.
   */
  function designList() {
    return (
      <ol className="mt-5 grid gap-4">
        {designs.map(d => {
          const picking = open === d.slot;
          return (
            <li key={d.slot} className={many ? "rounded-[16px] border-2 border-ink bg-white p-4 md:p-5" : ""}>
              {many && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-extrabold uppercase tracking-[0.04em]">{fill(t.design, { n: d.slot, total: designs.length })}</p>
                    <p className="meta text-[13px]">{d.label}{d.of > 1 ? ` · ${d.variant}/${d.of}` : ""}</p>
                  </div>
                  {!d.files.length && !picking && <span className="chip !bg-orange-tint">{t.notYet}</span>}
                  {state!.canUpload && !state!.approvedAt && !picking && (
                    <button type="button" className="btn btn-outline !py-2 text-[14px]" disabled={busy} onClick={() => setActive(d.slot)}>
                      <Upload size={15} strokeWidth={2.4} aria-hidden /> {d.files.length ? t.replace : t.upload}
                    </button>
                  )}
                </div>
              )}
              {d.files.length > 0 && !picking && filesOf(d)}
              {!many && complete && !picking && state!.canUpload && !state!.approvedAt && (
                <button type="button" className="btn btn-outline mt-5" disabled={busy} onClick={() => setActive(d.slot)}><Upload size={16} strokeWidth={2.4} aria-hidden /> {t.replace}</button>
              )}
              {picking && (
                <Picker code={code} pass={pass} maxMb={artworkMaxMb} slot={d.slot}
                  look={{ product: d.product as never, finish: d.finish as never, size: d.size as never }}
                  onCancel={d.files.length ? () => setActive(null) : undefined}
                  onBusy={setBusy} onDone={s => { setState(s); setActive(null); }} />
              )}
            </li>
          );
        })}
      </ol>
    );
  }

  function filesOf(d: ArtworkDesign) {
    return (
      <div className={many ? "mt-3" : "mt-5"}>
        {d.receivedAt && <p className="eyebrow">{fill(t.received, { date: fmtDay(d.receivedAt) })}</p>}
        <ul className="mt-2 grid gap-2">
          {d.files.map((f, i) => (
            <li key={f.id} className="flex items-center gap-3 rounded-xl border-2 border-ink bg-white px-4 py-3">
              <FileUp size={18} strokeWidth={2.4} aria-hidden className="shrink-0" />
              {d.files.length === 2 && <span className="chip shrink-0 !px-2 !py-0.5 text-[11px]">{i === 0 ? t.front : t.back}</span>}
              <span className="min-w-0 flex-1 truncate font-bold">{f.name}</span>
              <span className="meta shrink-0 tabular-nums">{fmtSize(f.size)}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
}

/** Choosing the files, the 3D preview, and sending them. */
function Picker({ code, pass, maxMb, slot, look, onDone, onCancel, onBusy }: {
  code: string; pass?: string; maxMb: number; slot: number; look?: Look;
  onDone: (s: ArtworkState) => void; onCancel?: () => void;
  /** told when sending starts and stops (and stops when the picker goes away) */
  onBusy?: (sending: boolean) => void;
}) {
  const { artwork: t, messages: m, forms: fm } = useContent();
  const fill = useFill();
  // one file for the front and one for the back; a front file can carry both sides (then no back file)
  const [files, setFiles] = useState<Record<Side, Picked | null>>({ front: null, back: null });
  const [opts, setOpts] = useState<CutOptions | null>(null);
  const [art, setArt] = useState<Record<Side, string | null>>({ front: null, back: null });
  const [over, setOver] = useState<Side | null>(null);
  const [error, setError] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  const spin = useRef(0);
  const urls = useRef<string[]>([]);
  const product = PRODUCTS.find(p => p.id === look?.product) ?? PRODUCTS[0];

  // object URLs are freed when replaced and when the box goes away
  useEffect(() => () => urls.current.forEach(u => URL.revokeObjectURL(u)), []);
  const keep = (...u: (string | null)[]) => { urls.current.forEach(x => URL.revokeObjectURL(x)); urls.current = u.filter((x): x is string => !!x); };

  const picked = [files.front, files.back].filter((p): p is Picked => !!p); // front first
  const onlyFront = !!files.front && !files.back;

  // draw the picked files onto the pouch whenever the files or the layout change
  useEffect(() => {
    let alive = true;
    (async () => {
      const { front: f, back: b } = files;
      if ((f && !f.art) || (b && !b.art)) return;
      if (f && !b) {
        // the front file alone: it may hold the back too (two pages, or both sides side by side)
        const { front, back } = await cutArtwork(f.art!, opts ?? f.art!.auto);
        if (!alive) { [front, back].forEach(u => u && URL.revokeObjectURL(u)); return; }
        keep(front, back); setArt({ front, back });
        return;
      }
      const [one, two] = await Promise.all([f, b].map(p => (p ? cutArtwork(p.art!, { ...p.art!.auto, split: false }) : null)));
      if (!alive) { [one?.front, two?.front].forEach(u => u && URL.revokeObjectURL(u)); return; }
      keep(one?.front ?? null, two?.front ?? null);
      setArt({ front: one?.front ?? null, back: two?.front ?? null });
    })().catch(() => {});
    return () => { alive = false; };
  }, [files, opts]);

  // stored on whichever side holds this file by then (Swap may have moved it while it was being read)
  const read = (file: File) => {
    void readArtwork(file).then(a => setFiles(cur => {
      const side = (["front", "back"] as const).find(s => cur[s]?.file === file);
      return side ? { ...cur, [side]: { file, art: a } } : cur;
    }));
  };
  // a file for one side; two files dropped at once go to the front and the back
  const choose = (side: Side, list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    setError("");
    if (chosen.length > 2) return setError(fill(m.artworkCount));
    const big = chosen.find(f => f.size > maxMb * 1024 * 1024);
    if (big) return setError(fill(m.artworkTooBig, { name: big.name }));
    const empty = chosen.find(f => f.size === 0);
    if (empty) return setError(fill(m.artworkEmpty, { name: empty.name }));
    setOpts(null);
    if (chosen.length === 2) {
      setFiles({ front: { file: chosen[0], art: null }, back: { file: chosen[1], art: null } });
      read(chosen[0]); read(chosen[1]);
    } else {
      setFiles(cur => ({ ...cur, [side]: { file: chosen[0], art: null } }));
      read(chosen[0]);
    }
    showBack(chosen.length === 2 ? "front" : side);
  };
  const clear = (side: Side) => { setFiles(cur => ({ ...cur, [side]: null })); setOpts(null); };
  const swap = () => { setFiles(cur => ({ front: cur.back, back: cur.front })); setOpts(null); };

  const single = onlyFront ? files.front!.art : null;
  const canSplit = !!single?.exact && (!!single.page2 || !!single.found);
  const cur = single ? opts ?? single.auto : null;
  function showBack(s: Side) { spin.current = s === "back" ? Math.PI : 0; }

  const send = async () => {
    setError("");
    setPercent(0);
    const fail = (msg: string) => { setPercent(null); setError(msg); };
    const files = picked; // front first, then back
    const started = await startArtworkUpload({ code, pass, slot, files: files.map(p => ({ name: p.file.name, size: p.file.size, mime: p.file.type })) }).catch(() => null);
    if (!started) return fail(fm.offline);
    if (!started.ok) return fail(started.error);
    const total = files.reduce((a, p) => a + p.file.size, 0);
    let done = 0;
    for (let i = 0; i < files.length; i++) {
      const { id, parts } = started.files[i];
      for (let part = 0; part < parts; part++) {
        const blob = files[i].file.slice(part * started.partBytes, (part + 1) * started.partBytes);
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          const r = await fetch(`/api/v1/artwork/${id}/${part}`, {
            method: "PUT", body: blob,
            headers: { "content-type": "application/octet-stream", "x-order": code, ...(pass ? { "x-artwork-pass": pass } : {}) },
          }).catch(() => null);
          ok = !!r?.ok;
          if (r && r.status >= 400 && r.status < 500 && r.status !== 429) break; // refused: retrying won't help
          if (!ok) await new Promise(res => setTimeout(res, 800 * (attempt + 1)));
        }
        if (!ok) return fail(fill(m.artworkFailed));
        done += blob.size;
        setPercent(Math.min(99, Math.round((done / total) * 100)));
      }
    }
    const finished = await finishArtworkUpload({ code, pass, fileIds: started.files.map(f => f.id) }).catch(() => null);
    if (!finished) return fail(fm.offline);
    if (!finished.ok) return fail(finished.error);
    setPercent(100);
    onDone(finished.state);
  };

  const sending = percent !== null;
  useEffect(() => { onBusy?.(sending); }, [sending, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);
  const sides: [Side, string][] = [["front", t.front], ["back", t.back]];

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-start">
      <div className="grid content-start gap-4">
        {/* one box for the front, one for the back */}
        <div className="grid gap-3 sm:grid-cols-2">
          {sides.map(([s, label]) => {
            const p = files[s];
            const a = p?.art;
            // the back box, empty, while the front file already shows a back
            const fromFront = s === "back" && !p && onlyFront && !!art.back;
            return (
              <div key={s} className="grid content-start gap-2">
                <p className="text-[13px] font-extrabold uppercase tracking-[0.04em]">{label}</p>
                <label
                  onDragOver={e => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)}
                  onDrop={e => { e.preventDefault(); setOver(null); if (!sending) choose(s, e.dataTransfer.files); }}
                  onClick={() => showBack(s)}
                  className={`relative flex min-h-[176px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-[3px] border-dashed border-ink px-4 py-5 text-center transition-colors ${over === s ? "bg-yellow" : p ? "bg-white hover:bg-yellow-tint" : "bg-yellow-tint hover:bg-yellow"} ${sending ? "pointer-events-none opacity-60" : ""}`}>
                  {art[s] && (p || fromFront)
                    // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to optimise
                    ? <img src={art[s]!} alt="" className="h-20 w-14 rounded-[6px] border-2 border-ink object-cover" />
                    : <span className="grid h-11 w-11 place-items-center rounded-full border-2 border-ink bg-pink text-white">
                        {p && !a ? <FileUp size={20} strokeWidth={2.4} aria-hidden className="animate-pulse" /> : <Upload size={20} strokeWidth={2.4} aria-hidden />}
                      </span>}
                  {p ? (
                    <>
                      <span className="block max-w-full truncate text-[14px] font-bold">{p.file.name}</span>
                      <span className="block text-[12px] font-semibold text-fg2">{!a ? t.reading : a.exact ? fill(t.onPouch, { kind: a.kind }) : t.teamOpens}</span>
                      <span className="text-[12px] font-extrabold uppercase tracking-[0.04em] underline">{t.changeFile}</span>
                    </>
                  ) : fromFront ? (
                    <span className="meta text-[13px]">{t.backFromFront}</span>
                  ) : (
                    <>
                      <span className="text-[14px] font-extrabold uppercase tracking-[0.04em]">{fill(t.chooseSide, { side: label })}</span>
                      <span className="meta text-[13px]">{t.dropOne}</span>
                    </>
                  )}
                  <input type="file" multiple={s === "front"} className="sr-only" disabled={sending} aria-label={fill(t.chooseSide, { side: label })}
                    onChange={e => { choose(s, e.target.files); e.target.value = ""; }} />
                </label>
                {s === "back" && !p && !fromFront && <p className="meta text-[12px] leading-[1.35]">{t.backOptional}</p>}
                {p && !sending && (
                  <button type="button" className="justify-self-start text-[12px] font-extrabold uppercase tracking-[0.04em] text-fg2 underline hover:text-ink" onClick={() => clear(s)}>
                    <X size={12} strokeWidth={3} aria-hidden className="mr-1 inline" />{t.remove}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="meta text-[13px]">{fill(t.types)}</p>

        {(canSplit || picked.length === 2 || cur?.split) && (
          <div className="flex flex-wrap gap-2">
            {canSplit && cur && (
              <button type="button" className="btn btn-outline !py-2" aria-pressed={cur.split}
                onClick={() => setOpts({ ...cur, split: !cur.split })}>{cur.split ? t.single : t.split}</button>
            )}
            {(picked.length === 2 || cur?.split) && (
              <button type="button" className="btn btn-outline !py-2"
                onClick={() => (picked.length === 2 ? swap() : cur && setOpts({ ...cur, swap: !cur.swap }))}>
                <ArrowLeftRight size={16} strokeWidth={2.4} aria-hidden /> {t.swap}
              </button>
            )}
          </div>
        )}

        {error && <p role="alert" className="flex items-start gap-2 text-[15px] font-bold"><CircleAlert aria-hidden size={18} strokeWidth={2.6} className="mt-0.5 shrink-0 text-pink-shade" />{error}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-pink btn-pop" disabled={!files.front || picked.some(p => !p.art) || sending} onClick={send}>
            <Upload size={17} strokeWidth={2.4} aria-hidden /> {sending ? fill(t.sending, { percent: percent ?? 0 }) : t.send}
          </button>
          {onCancel && !sending && <button type="button" className="btn btn-outline" onClick={onCancel}><X size={16} strokeWidth={2.4} aria-hidden /> {t.cancel}</button>}
        </div>
        {sending && (
          <div className="h-3 overflow-hidden rounded-full border-2 border-ink bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? 0}>
            <div className="h-full bg-pink transition-[width] duration-300" style={{ width: `${percent ?? 0}%` }} />
          </div>
        )}
      </div>

      <div>
        <PouchView zipper={product.zipper} finish={look?.finish} size={look?.size} spin={spin}
          artFront={art.front ? { url: art.front, ...PLACED } : null} artBack={art.back ? { url: art.back, ...PLACED } : null}
          className="relative h-[320px] rounded-[20px] border-2 border-ink bg-white md:h-[400px]" />
        <p className="meta mt-2">{fill(t.previewNote)}</p>
      </div>
    </div>
  );
}
