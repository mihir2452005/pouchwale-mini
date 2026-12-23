"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImageUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Field, ItemSubField, Section } from "@/content/fields";
import { resetContentSection, saveContentSection, uploadMedia } from "@/app/admin/actions";
import { useSave } from "./useSave";

type Values = Record<string, unknown>;
const HELP = "Blank line = new paragraph · “- ” starts a bullet · [words](link) makes a link · {company} {address} {days} {tolerance} {quantities} fill in live details.";

function Sub({ f, value, onChange, id }: { f: ItemSubField | Field; value: unknown; onChange: (v: unknown) => void; id: string }) {
  if (f.type === "text") return <input id={id} className="field" value={String(value ?? "")} onChange={e => onChange(e.target.value)} maxLength={300} />;
  if (f.type === "textarea") return <textarea id={id} className="field min-h-[120px]" value={String(value ?? "")} onChange={e => onChange(e.target.value)} maxLength={5000} />;
  if (f.type === "lines") {
    const list = Array.isArray(value) ? (value as string[]) : [];
    return <textarea id={id} className="field min-h-[100px]" value={list.join("\n")} onChange={e => onChange(e.target.value.split("\n"))} />;
  }
  return null;
}

function ImageInput({ f, value, onChange, canUpload, id }: { f: Extract<Field, { type: "image" }>; value: string | null; onChange: (v: string | null) => void; canUpload: boolean; id: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { run, pending, Notice } = useSave();
  return (
    <div className="grid gap-3">
      <div className={`grid min-h-[120px] place-items-center rounded-xl border-2 border-ink p-4 ${f.fallback.includes("white") ? "bg-pink" : "bg-white"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded or built-in file */}
        <img src={value ? `/api/v1/media/${value}` : f.fallback} alt="" className="max-h-[100px] w-auto" />
      </div>
      <p className="meta">{value ? "Uploaded image." : "Built-in file."}</p>
      {canUpload ? (
        <div className="flex flex-wrap gap-3">
          <input ref={input} id={id} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/avif" className="sr-only"
            onChange={e => {
              const file = e.target.files?.[0];
              if (!file) return;
              const fd = new FormData(); fd.set("file", file);
              run(() => uploadMedia(fd), "Uploaded. Press Save to put it on the site.", r => onChange(r.id));
              e.target.value = "";
            }} />
          <button type="button" className="btn btn-yellow" disabled={pending} onClick={() => input.current?.click()}>
            <ImageUp size={17} strokeWidth={2.4} aria-hidden /> {pending ? "Uploading…" : "Upload image"}</button>
          {value && <button type="button" className="btn btn-outline" onClick={() => onChange(null)}>Use the built-in file</button>}
        </div>
      ) : <p className="meta">Your role can’t upload images.</p>}
      <Notice />
    </div>
  );
}

/**
 * `groups` puts related fields together in one card, short ones side by side; fields in no group are left out.
 * `onValues` hears every change before it is saved, for a preview beside the form.
 */
export default function ContentEditor({ sectionKey, section, initial, canUpload, groups, onValues, savedText = "Draft saved. Preview it on the shop, then publish." }: {
  sectionKey: string; section: Section; initial: Values; canUpload: boolean;
  groups?: { title: string; help?: string; fields: string[] }[]; onValues?: (v: Values) => void; savedText?: string;
}) {
  const [v, setV] = useState<Values>(initial);
  const { run, pending, Notice } = useSave();
  const set = (k: string, val: unknown) => setV(s => ({ ...s, [k]: val }));
  useEffect(() => { onValues?.(v); }, [v, onValues]);
  const clean = () => Object.fromEntries(Object.entries(section.fields).map(([k, f]) => {
    const val = v[k];
    if (f.type === "lines") return [k, (val as string[]).map(s => s.trim()).filter(Boolean)];
    if (f.type === "items") return [k, (val as Values[]).map(it => Object.fromEntries(Object.entries(f.fields).map(([sk, sf]) =>
      [sk, sf.type === "lines" ? ((it[sk] as string[]) ?? []).map(s => s.trim()).filter(Boolean) : it[sk] ?? ""])))];
    return [k, val];
  }));

  const field = (k: string, f: Field) => {
    const id = `f-${k}`;
    return (
      <>
        <label htmlFor={id} className="field-label !text-[13px]">{f.label}</label>
        {f.help && <p className="meta mb-2">{f.help}</p>}
        {f.type === "lines" && <p className="meta mb-2">One per line.</p>}
        {f.type === "textarea" && !groups && <p className="meta mb-2">{HELP}</p>}
        {f.type === "image" ? <ImageInput f={f} id={id} value={(v[k] as string | null) ?? null} onChange={val => set(k, val)} canUpload={canUpload} />
          : f.type === "items" ? <ItemsInput f={f} value={(v[k] as Values[]) ?? []} onChange={val => set(k, val)} />
          : f.type === "color" ? (
            <div className="flex items-center gap-3">
              <input id={id} type="color" className="h-11 w-14 cursor-pointer rounded-lg border-2 border-ink bg-white p-0.5" value={String(v[k] ?? f.default).toLowerCase()} onChange={e => set(k, e.target.value)} />
              <code className="text-[14px] font-bold uppercase">{String(v[k] ?? f.default)}</code>
              {String(v[k] ?? f.default).toLowerCase() !== f.default.toLowerCase() && <button type="button" className="link-action text-[13px]" onClick={() => set(k, f.default)}>Original</button>}
            </div>)
          : f.type === "layout" ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-[15px] font-semibold">{Object.keys((v[k] as object) ?? {}).length} parts changed.</p>
              <Link href="/admin/visual" className="btn btn-yellow">Open Visual editor</Link>
              {Object.keys((v[k] as object) ?? {}).length > 0 && <button type="button" className="btn btn-outline" onClick={() => set(k, {})}>Put every part back</button>}
            </div>)
          : <Sub f={f} id={id} value={v[k]} onChange={val => set(k, val)} />}
      </>
    );
  };

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); run(() => saveContentSection(sectionKey, clean()), savedText); }}>
      {groups ? groups.map(g => (
        <section key={g.title} className="stamp p-5 md:p-6">
          <h2 className="pw-h4">{g.title}</h2>
          {g.help && <p className="meta mt-2">{g.help}</p>}
          <div className="mt-5 grid items-end gap-5 sm:grid-cols-2">
            {g.fields.map(k => {
              const f = section.fields[k];
              return <div key={k} className={f.type === "text" || f.type === "color" ? "" : "sm:col-span-2"}>{field(k, f)}</div>;
            })}
          </div>
        </section>
      )) : Object.entries(section.fields).map(([k, f]) => <section key={k} className="stamp p-5 md:p-6">{field(k, f)}</section>)}
      <div className={`sticky z-10 flex flex-wrap items-center gap-3 ${groups ? "stamp bottom-3 !bg-yellow p-4" : "bottom-0 -mx-4 border-t-2 border-ink bg-yellow px-4 py-4 md:-mx-8 md:px-8 lg:-mx-10 lg:px-10"}`}>
        <button className="btn btn-pink btn-pop" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn btn-outline" disabled={pending}
          onClick={() => { if (confirm("Put the original wording for this whole section into the draft? It goes live only when you publish.")) run(() => resetContentSection(sectionKey), "Original wording saved as a draft. Publish to make it live.", () => location.reload()); }}>
          <RotateCcw size={16} strokeWidth={2.4} aria-hidden /> Original wording</button>
        <Notice />
      </div>
    </form>
  );
}

function ItemsInput({ f, value, onChange }: { f: Extract<Field, { type: "items" }>; value: Values[]; onChange: (v: Values[]) => void }) {
  const blank = () => Object.fromEntries(Object.entries(f.fields).map(([k, sf]) => [k, sf.type === "lines" ? [] : ""]));
  const update = (i: number, k: string, val: unknown) => onChange(value.map((it, j) => j === i ? { ...it, [k]: val } : it));
  const move = (i: number, d: number) => { const n = [...value]; [n[i], n[i + d]] = [n[i + d], n[i]]; onChange(n); };
  return (
    <div className="grid gap-4">
      {value.map((it, i) => (
        <div key={i} className="rounded-xl border-2 border-ink bg-yellow-tint/40 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-[13px] font-extrabold uppercase tracking-[0.04em]">{f.itemLabel} {i + 1}</p>
            {!f.fixedCount && (
              <div className="flex gap-1">
                <button type="button" className="rounded-full border-2 border-ink bg-white p-1.5 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${f.itemLabel} ${i + 1} up`}><ArrowUp size={15} strokeWidth={2.6} /></button>
                <button type="button" className="rounded-full border-2 border-ink bg-white p-1.5 disabled:opacity-30" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${f.itemLabel} ${i + 1} down`}><ArrowDown size={15} strokeWidth={2.6} /></button>
                <button type="button" className="rounded-full border-2 border-ink bg-white p-1.5 hover:bg-pink-tint" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove ${f.itemLabel} ${i + 1}`}><Trash2 size={15} strokeWidth={2.6} /></button>
              </div>
            )}
          </div>
          <div className="grid gap-3">
            {Object.entries(f.fields).map(([k, sf]) => (
              <label key={k} className="block">
                <span className="field-label">{sf.label}{sf.type === "lines" ? " (one per line)" : ""}</span>
                <Sub f={sf} id={`i-${i}-${k}`} value={it[k]} onChange={val => update(i, k, val)} />
              </label>
            ))}
          </div>
        </div>
      ))}
      {!f.fixedCount && <button type="button" className="btn btn-outline justify-self-start" onClick={() => onChange([...value, blank()])}><Plus size={16} strokeWidth={2.6} aria-hidden /> Add {f.itemLabel.toLowerCase()}</button>}
    </div>
  );
}
