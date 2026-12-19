"use client";

import { useState } from "react";
import { Check, Download, MessageSquareWarning } from "lucide-react";
import { approveArtwork, askArtworkChanges } from "@/app/admin/actions";
import { fmtDateTime } from "./ui";
import { useSave } from "./useSave";

type File = { id: string; submission: number | null; name: string; size: number; createdAt: Date | string };
const fmtSize = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * The customer's artwork on an order: every version they sent (newest first) with downloads, and the two decisions.
 * Approve starts the dispatch clock; Ask for changes shows the note to the customer in Your orders and lets them upload again.
 */
export function ArtworkReview({ orderId, status, feedback, files, canEdit }: {
  orderId: string; status: string; feedback: string | null; files: File[]; canEdit: boolean;
}) {
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const { run, pending, Notice } = useSave();
  const versions = [...new Set(files.map(f => f.submission ?? 0))];
  const latest = versions[0];
  const waiting = status === "artwork_pending";

  return (
    <div className="grid gap-4">
      {feedback && (
        <p className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px]"><span className="font-extrabold">Asked the customer for a new file:</span> {feedback}</p>
      )}
      {!files.length ? (
        <p className="meta">No artwork uploaded yet. The customer can upload it in Your orders (or right after paying), and you&apos;ll see it here.</p>
      ) : versions.map(v => (
        <div key={v} className={v === latest ? "" : "opacity-70"}>
          <p className="eyebrow">{v === latest ? `Latest${versions.length > 1 ? ` (version ${v})` : ""}` : `Version ${v} (replaced)`} · {fmtDateTime(files.find(f => f.submission === v)!.createdAt)}</p>
          <ul className="mt-2 grid gap-2">
            {files.filter(f => (f.submission ?? 0) === v).map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-ink px-4 py-3">
                <span className="min-w-0 flex-1 break-all font-bold">{f.name}</span>
                <span className="meta tabular-nums">{fmtSize(f.size)}</span>
                <a href={`/api/v1/admin/artwork/${f.id}`} className="btn btn-outline !px-3 !py-1.5 text-[13px]" download>
                  <Download size={15} strokeWidth={2.4} aria-hidden /> Download
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {canEdit && waiting && !asking && (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-pink" disabled={pending} onClick={() => run(() => approveArtwork(orderId, ""), "Artwork approved. The dispatch clock has started.")}>
            <Check size={17} strokeWidth={2.6} aria-hidden /> Approve artwork
          </button>
          <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setAsking(true)}>
            <MessageSquareWarning size={17} strokeWidth={2.4} aria-hidden /> Ask for changes
          </button>
        </div>
      )}
      {canEdit && asking && (
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); run(() => askArtworkChanges(orderId, note), "Sent. The customer sees your note in Your orders and can upload a new file.", () => { setNote(""); setAsking(false); }); }}>
          <label><span className="field-label">What should the customer change?</span>
            <textarea className="field min-h-[100px]" value={note} onChange={e => setNote(e.target.value)} maxLength={1000} required
              placeholder="For example: the barcode is too small to scan. Please send it at least 25 mm wide." />
            <span className="meta mt-1 block">The customer sees this exactly as written. Call or WhatsApp them too, so they know to look.</span></label>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink" disabled={pending}>{pending ? "Sending…" : "Send to the customer"}</button>
            <button type="button" className="btn btn-outline" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </form>
      )}
      {canEdit && !waiting && files.length > 0 && status === "placed" && feedback && <p className="meta">Waiting for the customer&apos;s new file.</p>}
      <Notice />
    </div>
  );
}
