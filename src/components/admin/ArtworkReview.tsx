"use client";

import { useState } from "react";
import { Check, Download, Eye, MessageSquareWarning, ShieldAlert, ShieldCheck } from "lucide-react";
import { approveArtwork, askArtworkChanges } from "@/app/admin/actions";
import { ARTWORK_RISKS, foundSomething, isArtworkRisk, onlyFormat } from "@/lib/artwork-risks";
import { canShow, maybePdf } from "@/lib/artwork-types";
import { ArtworkPreview } from "./ArtworkPreview";
import { fmtDateTime } from "./ui";
import { useSave } from "./useSave";

type File = { id: string; submission: number | null; slot: number; name: string; mime: string; size: number; risks: string[] | null; createdAt: Date | string };
type Design = { slot: number; label: string };
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * The customer's artwork on an order, design by design: the current files (newest version) with downloads, older
 * versions under them, and the two decisions. Approve starts the dispatch clock (only once every design has a file);
 * Ask for changes shows the note to the customer in Your orders and lets them upload again; until a new file arrives,
 * the team can still go ahead with the artwork already here.
 */
export function ArtworkReview({ orderId, status, feedback, files, designs, canEdit, seesPhone }: {
  orderId: string; status: string; feedback: string | null; files: File[]; designs: Design[]; canEdit: boolean; seesPhone: boolean;
}) {
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [viewing, setViewing] = useState<File | null>(null);
  const { run, pending, Notice } = useSave();
  const waiting = status === "artwork_pending";
  const many = designs.length > 1;
  const missing = designs.filter(d => !files.some(f => f.slot === d.slot)).length;

  // approving is typed, not just clicked: it starts the dispatch days and closes the customer's upload
  const ready = typed.trim().toLowerCase() === "approved";
  const seen = Math.max(0, ...files.map(f => f.submission ?? 0));
  const approveForm = (asSent: boolean, label: string) => (
    <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (ready) run(() => approveArtwork(orderId, { typed, seen, asSent }), "", () => setTyped("")); }}>
      <label htmlFor="approve-word" className="field-label !mb-0">To approve, type Approved</label>
      <div className="flex flex-wrap items-center gap-3">
        <input id="approve-word" className="field min-w-[180px] flex-1 basis-[180px] sm:max-w-[220px]" value={typed} onChange={e => setTyped(e.target.value)} maxLength={50}
          placeholder="Approved" autoComplete="off" spellCheck={false} />
        <button className="btn btn-pink" disabled={pending || !ready}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Approving…" : label}</button>
      </div>
      <p className="meta">Approving starts the dispatch days, and the customer can no longer upload a new file.</p>
    </form>
  );

  return (
    <div className="grid gap-4">
      {feedback && (
        <p className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px]"><span className="font-extrabold">Asked the customer for a new file:</span> {feedback}</p>
      )}
      {many && <p className="meta">{designs.length} variants on this order{missing ? `, ${missing} still to come` : ", all uploaded"}. You can approve once every variant has a file.</p>}
      {!files.length ? (
        <p className="meta">No artwork uploaded yet. The customer can upload it in Your orders (or right after paying), and you&apos;ll see it here.</p>
      ) : designs.map(d => {
        const mine = files.filter(f => f.slot === d.slot);
        const versions = [...new Set(mine.map(f => f.submission ?? 0))].sort((a, b) => b - a);
        return (
          <div key={d.slot} className={many ? "rounded-xl border-2 border-ink p-4" : ""}>
            {many && <p className="font-extrabold">Variant {d.slot} of {designs.length} <span className="meta font-semibold">· {d.label}</span></p>}
            {!mine.length && <p className="meta mt-1">Not uploaded yet.</p>}
            {versions.map((v, i) => (
              <div key={v} className={`${many ? "mt-3" : ""} ${i === 0 ? "" : "opacity-70"}`}>
                <p className="eyebrow">{i === 0 ? `Latest${versions.length > 1 ? ` (version ${versions.length})` : ""}` : `Version ${versions.length - i} (replaced)`} · {fmtDateTime(mine.find(f => (f.submission ?? 0) === v)!.createdAt)}</p>
                <ul className="mt-2 grid gap-2">
                  {mine.filter(f => (f.submission ?? 0) === v).map((f, k, all) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-ink px-4 py-3">
                      <span className="chip shrink-0 !px-2 !py-0.5 text-[11px]">{all.length === 2 ? (k === 0 ? "Front" : "Back") : "One file"}</span>
                      <span className="min-w-0 flex-1 break-all font-bold">{f.name}</span>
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
            ))}
          </div>
        );
      })}

      {canEdit && waiting && !asking && (
        <div className="grid gap-4">
          {approveForm(false, "Approve artwork")}
          <button type="button" className="btn btn-outline justify-self-start" disabled={pending} onClick={() => setAsking(true)}>
            <MessageSquareWarning size={17} strokeWidth={2.4} aria-hidden /> Ask for changes
          </button>
        </div>
      )}
      {canEdit && asking && (
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); run(() => askArtworkChanges(orderId, note), "Sent. The customer sees your note in Your orders and can upload a new file.", () => { setNote(""); setAsking(false); }); }}>
          <label><span className="field-label">What should the customer change?</span>
            <textarea className="field min-h-[100px]" value={note} onChange={e => setNote(e.target.value)} maxLength={1000} required
              placeholder="For example: the barcode is too small to scan. Please send it at least 25 mm wide." />
            <span className="meta mt-1 block">The customer sees this exactly as written, also by email if they gave an address.{seesPhone && " If they gave none, call or WhatsApp them so they know to look."}</span></label>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink" disabled={pending}>{pending ? "Sending…" : "Send to the customer"}</button>
            <button type="button" className="btn btn-outline" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </form>
      )}
      {canEdit && !waiting && files.length > 0 && status === "placed" && feedback && (
        <div className="grid gap-3">
          <p className="meta">Waiting for the customer&apos;s new file.{missing ? "" : " Changed your mind? You can go ahead with the artwork they already sent."}</p>
          {!missing && approveForm(true, "Approve old artwork")}
        </div>
      )}
      <Notice />
      {viewing && <ArtworkPreview file={viewing} onClose={() => setViewing(null)} />}
    </div>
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
