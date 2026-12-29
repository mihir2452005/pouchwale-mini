"use client";

import { useState } from "react";
import { Check, Download, Eye, MessageSquareWarning, Send, ShieldAlert, ShieldCheck } from "lucide-react";
import { askArtworkChanges, recordCustomerApproval, routeArtwork } from "@/app/admin/actions";
import { ARTWORK_RISKS, foundSomething, isArtworkRisk, onlyFormat } from "@/lib/artwork-risks";
import { ART_LABEL, type ArtStep } from "@/lib/production";
import { canShow, maybePdf } from "@/lib/artwork-types";
import { ArtworkPreview } from "./ArtworkPreview";
import { DesignerSelect, type DesignerChoice } from "./DesignerPicker";
import { DesignUpload } from "./DesignUpload";
import { fmtDateTime } from "./ui";
import { useSave } from "./useSave";

type File = { id: string; submission: number | null; slot: number; name: string; mime: string; size: number; risks: string[] | null; createdAt: Date | string };
type Design = { slot: number; label: string };
/** Where one variant is once it went to the designer. */
export type ArtJob = { slot: number; art: ArtStep; designerNote: string; customerNote: string | null; proof: number | null };
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * The artwork of an order, variant by variant: the customer's files, our design in the company format, and what comes
 * next. The artwork manager sends it to the designer or asks the customer for a new file; the designer uploads our
 * version; the customer approves it in Your orders. Nobody here approves for them, unless recording an approval given
 * by phone is switched on (Production setup).
 */
export function ArtworkReview({ orderId, status, feedback, files, proofs, jobs, designs, designers, designer, canRoute, canDesign, canRecord, seesPhone }: {
  orderId: string; status: string; feedback: string | null; files: File[]; proofs: File[]; jobs: ArtJob[]; designs: Design[];
  /** who the artwork can go to, and who has it already */
  designers: DesignerChoice[]; designer: string | null;
  canRoute: boolean; canDesign: boolean; canRecord: boolean; seesPhone: boolean;
}) {
  const [note, setNote] = useState("");
  const [forDesigner, setForDesigner] = useState("");
  const only = designers.filter(d => d.designerOnly);
  const [to, setTo] = useState(designer ?? (only.length === 1 ? only[0].id : ""));
  const [asking, setAsking] = useState(false);
  const [slots, setSlots] = useState<number[]>([]);
  const [viewing, setViewing] = useState<File | null>(null);
  const { run, pending, Notice } = useSave();
  const many = designs.length > 1;
  const jobOf = (slot: number) => jobs.find(j => j.slot === slot);
  const missing = designs.filter(d => !files.some(f => f.slot === d.slot)).length;
  const open = status === "artwork_pending" || status === "placed";
  const seen = Math.max(0, ...files.map(f => f.submission ?? 0));
  // still to go to the designer; the customer was asked for a new file but the team may go ahead with what is here
  const toSend = designs.filter(d => { const j = jobOf(d.slot); return !j || j.art === "new_file"; });
  const canSend = canRoute && open && files.length > 0 && !missing && toSend.length > 0 && (status === "artwork_pending" || !!feedback);
  const unapproved = designs.filter(d => jobOf(d.slot)?.art !== "approved");
  const canAsk = canRoute && open && files.length > 0 && unapproved.length > 0 && !(status === "placed" && feedback);

  const versionsOf = (all: File[], slot: number) => {
    const mine = all.filter(f => f.slot === slot);
    return [...new Set(mine.map(f => f.submission ?? 0))].sort((a, b) => b - a).map(v => mine.filter(f => (f.submission ?? 0) === v));
  };
  const fileList = (versions: File[][], what: string) => versions.map((set, i) => (
    <div key={set[0].submission ?? 0} className={`mt-3 ${i === 0 ? "" : "opacity-70"}`}>
      <p className="eyebrow">{what}{i > 0 ? `, version ${versions.length - i} (replaced)` : versions.length > 1 ? `, version ${versions.length}` : ""} · {fmtDateTime(set[0].createdAt)}</p>
      <ul className="mt-2 grid gap-2">
        {set.map((f, k) => (
          <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-ink bg-white px-4 py-3">
            <span className="chip shrink-0 !px-2 !py-0.5 text-[11px]">{set.length === 2 ? (k === 0 ? "Front" : "Back") : "One file"}</span>
            <span className="min-w-[min(220px,100%)] flex-1 break-all font-bold max-sm:order-first max-sm:basis-full">{f.name}</span>
            <span className="meta tabular-nums">{fmtSize(f.size)}</span>
            {canShow(f.mime) && !onlyFormat(f.risks ?? []) && (
              <button type="button" className="btn btn-outline !px-3 !py-1.5 text-[13px]" onClick={() => setViewing(f)}>
                <Eye size={15} strokeWidth={2.4} aria-hidden /> View safely
              </button>
            )}
            <a href={`/api/v1/admin/artwork/${f.id}`} className="btn btn-outline !px-3 !py-1.5 text-[13px]" download
              onClick={e => { if (warned(f) && !confirm("The safety check has a warning for this file. Opening it could harm this computer. Download it anyway?")) e.preventDefault(); }}>
              <Download size={15} strokeWidth={2.4} aria-hidden /> {warned(f) ? "Download anyway" : "Download"}
            </a>
            <SafetyNote file={f} />
          </li>
        ))}
      </ul>
    </div>
  ));

  return (
    <div className="grid gap-4">
      {feedback && (
        <p className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px]"><span className="font-extrabold">Asked the customer for a new file:</span> {feedback}</p>
      )}
      {many && <p className="meta">{designs.length} variants on this order{missing ? `, ${missing} still to come. They go to the designer once every variant has a file` : ""}.</p>}
      {!files.length ? (
        <p className="meta">No artwork uploaded yet. The customer can upload it in Your orders (or right after paying), and you&apos;ll see it here.</p>
      ) : designs.map(d => {
        const job = jobOf(d.slot), mine = versionsOf(files, d.slot), ours = versionsOf(proofs, d.slot);
        return (
          <div key={d.slot} className={many ? "rounded-xl border-2 border-ink p-4" : ""}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {many && <p className="font-extrabold">Variant {d.slot} of {designs.length} <span className="meta font-semibold">· {d.label}</span></p>}
              {job && <span className={`chip ${job.art === "changes" ? "!bg-pink text-white" : "!bg-yellow"}`}>{ART_LABEL[job.art]}</span>}
            </div>
            {job?.art === "changes" && job.customerNote && (
              <div className="mt-3 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3"><p className="font-extrabold">The customer wants this changed:</p><p className="mt-1 whitespace-pre-line">{job.customerNote}</p></div>
            )}
            {job?.designerNote && job.art !== "approved" && <p className="mt-3 whitespace-pre-line"><span className="font-extrabold">Note for the designer:</span> {job.designerNote}</p>}
            {fileList(ours, "Our design")}
            {mine.length ? fileList(mine, "From the customer") : <p className="meta mt-1">Not uploaded yet.</p>}
            {canDesign && status !== "cancelled" && job && ["designing", "changes", "proof"].includes(job.art) && <DesignUpload orderId={orderId} slot={d.slot} again={!!job.proof} />}
            {canRecord && job?.art === "proof" && job.proof && status !== "cancelled" && <PhoneApproval orderId={orderId} slot={d.slot} version={job.proof} />}
          </div>
        );
      })}

      {canSend && !asking && (
        <form className="grid gap-3 rounded-xl border-2 border-ink p-4" onSubmit={e => { e.preventDefault(); run(() => routeArtwork(orderId, { note: forDesigner, seen, designerId: to }), "Sent to the designer.", () => setForDesigner("")); }}>
          <DesignerSelect designers={designers} value={to} onChange={setTo} label="Designer" />
          <label><span className="field-label">Note for the designer (optional)</span>
            <textarea className="field min-h-[80px]" value={forDesigner} onChange={e => setForDesigner(e.target.value)} maxLength={1000} placeholder="For example: keep the logo exactly as sent, the barcode goes on the back." />
            <span className="meta mt-1 block">Only the team sees this note.{many && toSend.length < designs.length ? ` Goes with variant ${toSend.map(d => d.slot).join(", ")}.` : ""}</span></label>
          <button className="btn btn-pink justify-self-start" disabled={pending || !to}><Send size={17} strokeWidth={2.4} aria-hidden /> {pending ? "Sending…" : feedback ? "Send what is here to the designer" : "Send to the designer"}</button>
        </form>
      )}
      {canAsk && !asking && (
        <button type="button" className="btn btn-outline justify-self-start" disabled={pending} onClick={() => { setSlots(unapproved.map(d => d.slot)); setAsking(true); }}>
          <MessageSquareWarning size={17} strokeWidth={2.4} aria-hidden /> Ask the customer for a new file
        </button>
      )}
      {canRoute && asking && (
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); run(() => askArtworkChanges(orderId, note, jobs.length ? slots : null), "Sent. The customer sees your note in Your orders and can upload a new file.", () => { setNote(""); setAsking(false); }); }}>
          {many && jobs.length > 0 && (
            <fieldset><legend className="field-label">Which variants need a new file?</legend>
              <div className="flex flex-wrap gap-4">{unapproved.map(d => (
                <label key={d.slot} className="flex items-center gap-2 font-bold"><input type="checkbox" className="h-5 w-5 accent-[var(--pw-pink)]" checked={slots.includes(d.slot)}
                  onChange={e => setSlots(s => (e.target.checked ? [...s, d.slot] : s.filter(x => x !== d.slot)))} /> Variant {d.slot}</label>))}</div>
            </fieldset>
          )}
          <label><span className="field-label">What should the customer change?</span>
            <textarea className="field min-h-[100px]" value={note} onChange={e => setNote(e.target.value)} maxLength={1000} required
              placeholder="For example: the logo is too blurred to print. Please send it as a PDF." />
            <span className="meta mt-1 block">The customer sees this exactly as written, also by email if they gave an address.{seesPhone && " If they gave none, call or WhatsApp them so they know to look."}</span></label>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink" disabled={pending || (many && jobs.length > 0 && !slots.length)}>{pending ? "Sending…" : "Send to the customer"}</button>
            <button type="button" className="btn btn-outline" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </form>
      )}
      <Notice />
      {viewing && <ArtworkPreview file={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** Writes down an approval given by phone or WhatsApp: who said yes, how and when. */
function PhoneApproval({ orderId, slot, version }: { orderId: string; slot: number; version: number }) {
  const [how, setHow] = useState("");
  const { run, pending, Notice } = useSave();
  return (
    <form className="mt-4 grid gap-3 rounded-xl border-2 border-ink p-4" onSubmit={e => { e.preventDefault(); if (confirm("Record that the customer approved this design? It goes to printing and can’t be changed after that.")) run(() => recordCustomerApproval(orderId, { slot, version, how }), "", () => setHow("")); }}>
      <label><span className="field-label">The customer approved by phone or WhatsApp?</span>
        <input className="field" value={how} onChange={e => setHow(e.target.value)} minLength={5} maxLength={300} required placeholder="For example: approved on call with the owner, 28 December, 4 pm" />
        <span className="meta mt-1 block">Saved in the history with your name.</span></label>
      <button className="btn btn-outline justify-self-start" disabled={pending || how.trim().length < 5}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Saving…" : "Record the approval"}</button>
      <Notice />
    </form>
  );
}

/** The check found something, or should have been able to look and couldn't. */
const warned = (f: File) => !!f.risks?.length && !onlyFormat(f.risks);

/** What the safety check says about a file (src/server/pdf-check.ts). */
function SafetyNote({ file: f }: { file: File }) {
  if (!f.risks) return <p className="meta basis-full">Not checked yet. Reload the page to check this file.</p>;
  if (!f.risks.length) {
    return maybePdf(f.mime)
      ? <p className="meta flex basis-full items-center gap-1.5"><ShieldCheck size={15} strokeWidth={2.4} aria-hidden /> No hidden scripts or files found</p> : null;
  }
  if (onlyFormat(f.risks)) {
    return <p className="meta basis-full">{ARTWORK_RISKS.format} Download it and open it only in {maybePdf(f.mime) ? "Illustrator" : "CorelDRAW. If it asks about macros, don’t allow them"}.</p>;
  }
  return (
    <div role="alert" className="basis-full rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[14px]">
      <p className="flex items-center gap-2 font-extrabold"><ShieldAlert size={17} strokeWidth={2.4} aria-hidden /> {foundSomething(f.risks) ? "Warning: don’t open this file on your computer" : "This file couldn’t be checked fully"}</p>
      <ul className="mt-1 list-disc pl-6">{f.risks.filter(isArtworkRisk).map(r => <li key={r}>{ARTWORK_RISKS[r]}</li>)}</ul>
      <p className="mt-1">Use View safely to see the design, or ask the customer for a new file.</p>
    </div>
  );
}
