"use client";

import { useState } from "react";
import { Check, Download, Eye, Mail, Printer, TriangleAlert, Undo2 } from "lucide-react";
import { finishJobStage, resendPo, savePoLayers, setDispatchAwb, undoJobStage } from "@/app/admin/actions";
import { EWAY_ABOVE, rupees } from "@/lib/invoice";
import { STAGE_LABEL, nextStage, type Layer, type Stage } from "@/lib/production";
import { ArtworkPreview } from "./ArtworkPreview";
import { LayerInputs } from "./LayerInputs";
import type { InvoiceState } from "@/server/invoices";
import { useSave } from "./useSave";

export function ViewDesign({ file }: { file: { id: string; name: string; mime: string; size: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-ink px-3 py-2">
      <span className="min-w-0 break-all text-[14px] font-bold">{file.name}</span>
      <button type="button" className="btn btn-outline !px-3 !py-1.5 text-[13px]" onClick={() => setOpen(true)}><Eye size={15} strokeWidth={2.4} aria-hidden /> View</button>
      <a className="btn btn-outline !px-3 !py-1.5 text-[13px]" href={`/api/v1/admin/artwork/${file.id}`} download><Download size={15} strokeWidth={2.4} aria-hidden /> Download</a>
      {open && <ArtworkPreview file={file} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** In Dispatch: the invoice that travels with the goods, or a clear warning that it is not approved yet. It never stops the dispatch. */
export function DispatchInvoice({ inv, left, addressChangedAt }: { inv: InvoiceState | null; left: boolean; addressChangedAt: Date | null }) {
  if (inv?.status === "approved" && !inv.waitsForIrn) return (
    <p className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border-2 border-ink bg-blue-tint px-4 py-3 text-[15px] font-bold">Invoice {inv.number} is approved.
      <a className="btn btn-outline !px-3 !py-1.5 text-[13px]" href={`/api/v1/admin/invoices/${inv.id}?copies=3`} target="_blank" rel="noreferrer"><Printer size={15} strokeWidth={2.4} aria-hidden /> Print it for the parcel</a>
      {addressChangedAt && inv.issuedAt && addressChangedAt > inv.issuedAt && <span className="w-full">The delivery address was changed after it was approved, so it shows the old one. {left ? "Tell the accountant." : "Ask the accountant before you send the parcel."}</span>}
      {inv.total > EWAY_ABOVE && !inv.ewayBill && <span className="w-full">It is above {rupees(EWAY_ABOVE)} and has no e-way bill number yet. {left ? "Tell the accountant." : "Ask the accountant before you send the parcel."}</span>}</p>
  );
  return (
    <p role="alert" className="mt-5 flex items-start gap-2 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold"><TriangleAlert size={19} strokeWidth={2.4} className="mt-0.5 shrink-0" aria-hidden />
      {inv?.waitsForIrn ? left ? `This parcel left before invoice ${inv.number} had its e-invoice number.` : `Invoice ${inv.number} waits for its e-invoice number (IRN). Goods should travel with it, so ask the accountant before you send the parcel.`
        : left ? "This parcel left without an approved invoice." : `The invoice is not approved yet${inv?.status === "sent_back" ? ": the accountant sent it back" : ""}. Goods should travel with it, so ask the accountant before you send the parcel.`}</p>
  );
}

/** Marks a job done at this stage, so it appears at the next one. */
export function StageDone({ jobId, stage, code, courier, awb, parcel }: { jobId: string; stage: Stage; code: string; courier: string; awb: string; /** only in Dispatch: address, phone and AWB as this page shows them */ parcel?: string }) {
  const [v, setV] = useState({ note: "", courier, awb });
  const { run, pending, Notice } = useSave();
  const last = stage === "dispatch";
  const to = nextStage(stage);
  return (
    <form className="mt-5 grid gap-4 border-t-2 border-ink pt-5" onSubmit={e => {
      e.preventDefault();
      const missing = [!v.courier.trim() && "courier", !v.awb.trim() && "AWB number"].filter(Boolean).join(" or ");
      if (last && !confirm(`${missing ? `No ${missing} entered, so the customer can’t track the parcel.\n\n` : ""}Mark ${code} as dispatched? Once every variant of the order has left, the customer is told and this can’t be undone.`)) return;
      run(() => finishJobStage(jobId, stage, last ? { ...v, seen: parcel } : { note: v.note }), "");
    }}>
      <div className="grid gap-4 md:grid-cols-3">
        {last && <>
          <label><span className="field-label">Courier</span><input className="field" value={v.courier} maxLength={300} onChange={e => setV({ ...v, courier: e.target.value })} /></label>
          <label><span className="field-label">AWB number</span><input className="field" value={v.awb} maxLength={300} onChange={e => setV({ ...v, awb: e.target.value })} /></label>
        </>}
        <label className={last ? "" : "md:col-span-3"}><span className="field-label">Note for the team (optional)</span><input className="field" value={v.note} maxLength={300} onChange={e => setV({ ...v, note: e.target.value })} /></label>
      </div>
      <button className="btn btn-pink justify-self-start" disabled={pending}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Saving…" : last ? "Done: dispatched" : `Done: send to ${STAGE_LABEL[to]}`}</button>
      <Notice />
    </form>
  );
}

/** In Dispatch, after a parcel has left: its missing AWB number, or a correction. */
export function ParcelAwb({ jobId, courier, awb, parcels }: { jobId: string; courier: string; awb: string; parcels: boolean }) {
  const [v, setV] = useState({ courier, awb });
  const [open, setOpen] = useState(!awb);
  const { run, pending, Notice } = useSave();
  if (!open) return (
    <div className="mt-5 grid gap-3 border-t-2 border-ink pt-5">
      <p className="font-bold">Sent with {[courier, awb].filter(Boolean).join(" ")}</p>
      <button type="button" className="btn btn-outline justify-self-start" onClick={() => { setV({ courier, awb }); setOpen(true); }}>Correct the AWB number</button>
      <Notice />
    </div>
  );
  return (
    <form className="mt-5 grid gap-4 border-t-2 border-ink pt-5" onSubmit={e => { e.preventDefault(); run(() => setDispatchAwb(jobId, { ...v, was: { courier, awb } }), "", () => setOpen(false)); }}>
      <p className="font-bold">{awb ? "Correct the courier or AWB number." : "This order left without an AWB number."}{parcels && " If it left in several parcels, enter every number, with a comma between them."}</p>
      <div className="grid gap-4 md:grid-cols-2">
        <label><span className="field-label">Courier</span><input className="field" value={v.courier} maxLength={300} required onChange={e => setV({ ...v, courier: e.target.value })} /></label>
        <label><span className="field-label">AWB number</span><input className="field" value={v.awb} maxLength={300} required onChange={e => setV({ ...v, awb: e.target.value })} /></label>
      </div>
      <button className="btn btn-pink justify-self-start" disabled={pending}><Check size={17} strokeWidth={2.6} aria-hidden /> {pending ? "Saving…" : "Save"}</button>
      <Notice />
    </form>
  );
}

export function StageUndo({ jobId, stage, code }: { jobId: string; stage: Stage; code: string }) {
  const { run, pending, Notice } = useSave();
  return (
    <div className="mt-5 grid gap-3">
      <button type="button" className="btn btn-outline justify-self-start" disabled={pending}
        onClick={() => { if (confirm(`Take ${code} back to ${STAGE_LABEL[stage]}?`)) run(() => undoJobStage(jobId, stage), `Back in ${STAGE_LABEL[stage]}.`); }}>
        <Undo2 size={16} strokeWidth={2.4} aria-hidden /> Not done after all
      </button>
      <Notice />
    </div>
  );
}

/** For the PO manager: email the PO again, and change the layers of this one PO. */
export function PoTools({ jobId, layers }: { jobId: string; layers: Layer[] }) {
  const [edit, setEdit] = useState<Layer[] | null>(null);
  const { run, pending, Notice } = useSave();
  return (
    <div className="mt-5 grid gap-4 border-t-2 border-ink pt-5">
      {edit ? (
        <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => savePoLayers(jobId, edit), "Layers saved. Print the job bag sheet again.", () => setEdit(null)); }}>
          <LayerInputs layers={edit} onChange={setEdit} name="this PO" />
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink" disabled={pending}>Save layers</button>
            <button type="button" className="btn btn-outline" disabled={pending} onClick={() => run(() => savePoLayers(jobId), "Now the same as Production setup.", () => setEdit(null))}>Use the ones from Production setup</button>
            <button type="button" className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-outline" disabled={pending} onClick={() => run(() => resendPo(jobId), "")}><Mail size={16} strokeWidth={2.4} aria-hidden /> Email the PO again</button>
          <button type="button" className="btn btn-outline" onClick={() => setEdit(layers)}>Change the layers</button>
        </div>
      )}
      <Notice />
    </div>
  );
}
