"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { pincodeStatus, savePincodeKey, startPincodeUpdate, uploadPincodes } from "@/app/admin/actions";
import type { PincodeView } from "@/server/pincodes";
import { packRows, splitPacked, tallyCsv, MIN_PINCODES } from "@/lib/pincodes";
import { useSave } from "./useSave";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "never");

/**
 * Admin → Payments, OTP & email → Pincode directory: our own copy of India's pincodes, used to fill in the city at
 * checkout and on the sample kit form. Shows when it was last updated, offers "Update now" once a month (or as soon
 * as data.gov.in has a newer list), and takes a CSV upload when the download isn't possible.
 */
export function PincodeDirectory({ initial }: { initial: PincodeView }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [key, setKey] = useState("");
  const keySave = useSave();
  const update = useSave();
  const upload = useSave();
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const running = !!view.job && !view.job.finished;

  // the server's view changes after every save (router.refresh)
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) { setSeen(initial); setView(initial); }

  // follow a running download until it ends
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const r = await pincodeStatus().catch(() => null);
      if (!r?.ok) return;
      setView(r.view);
      if (r.view.job?.finished) router.refresh();
    }, 2500);
    return () => clearInterval(t);
  }, [running, router]);

  async function onFile(f: File | undefined) {
    setFileError("");
    upload.clear();
    if (!f) return;
    setReading(true);
    try {
      const tally = tallyCsv(await f.text());
      if (!tally) return setFileError("This file has no Pincode, District and StateName columns. Download the All India Pincode Directory CSV from data.gov.in.");
      const rows = tally.rows();
      if (rows.length < MIN_PINCODES) return setFileError(`Only ${rows.length.toLocaleString("en-IN")} pincodes in this file; the full list has about 19,000. Nothing was changed.`);
      // sent in a few pieces, each well under the upload limit; the last one swaps the list in
      const pieces = splitPacked(packRows(rows));
      const id = crypto.randomUUID();
      upload.run(async () => {
        let last: Awaited<ReturnType<typeof uploadPincodes>> = { ok: false, error: "Nothing to send." };
        for (let part = 0; part < pieces.length; part++) {
          last = await uploadPincodes({ id, part, parts: pieces.length, rows: pieces[part] });
          if (!last.ok) break;
        }
        return last;
      }, "");
    } finally {
      setReading(false);
      if (file.current) file.current.value = "";
    }
  }

  const job = view.job;
  return (
    <section className="stamp mt-6 grid gap-4 p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pw-h4">Pincode directory</h2>
        {view.due && !running && <span className="chip !bg-yellow">{view.count === 0 ? "Not loaded yet" : view.needsTowns ? "Load again" : view.newer ? "New list available" : "Update due"}</span>}
      </div>
      <p className="meta">
        Customers type their pincode first and the city fills itself in, from this list. Pincodes not in it are looked up with India Post&rsquo;s
        public service instead. Source: All India Pincode Directory, Department of Posts, on data.gov.in (Government Open Data Licence – India).
      </p>

      {view.needsTowns && !running && (
        <p className="rounded-xl border-2 border-ink bg-yellow-tint px-3 py-2 text-[14px] font-bold">
          This list was saved with older city rules, so some pincodes fill in less well (an area instead of the city for the outer parts of big cities). Upload the same CSV again, or press Update now, to use the newer rules.
        </p>
      )}

      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        <div><dt className="field-label">Pincodes saved</dt><dd className="text-[20px] font-extrabold">{view.count.toLocaleString("en-IN")}</dd></div>
        <div><dt className="field-label">Last updated here</dt><dd className="font-bold">{fmt(view.importedAt)}{view.source && <span className="meta"> · {view.source === "csv" ? "CSV upload" : "data.gov.in"}</span>}</dd></div>
        <div><dt className="field-label">Government list updated</dt><dd className="font-bold">{view.latest ? fmt(view.latest) : view.apiKey ? "couldn't check right now" : "save the API key to check"}</dd></div>
      </dl>

      {/* the download */}
      <div className="grid gap-3 border-t-2 border-ink pt-4">
        <p className="font-bold">Download from data.gov.in</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-[260px] flex-1 gap-1"><span className="field-label">data.gov.in API key</span>
            <input className="field font-mono" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" spellCheck={false} value={key} onChange={e => setKey(e.target.value.trim())}
              placeholder={view.apiKey ? `Saved (${view.apiKey}). Leave blank to keep it.` : "Not saved yet"} /></label>
          <button type="button" className="btn btn-outline" disabled={keySave.pending || !key || !view.secretReady}
            onClick={() => keySave.run(() => savePincodeKey(key), "", () => setKey(""))}>{keySave.pending ? "Checking…" : "Save key"}</button>
        </div>
        <keySave.Notice />
        <span className="meta">Free: sign up on data.gov.in, then copy the key from My Account. It is stored encrypted and checked with data.gov.in before saving.</span>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={`btn ${view.due ? "btn-pink btn-pop" : "btn-outline"}`} disabled={update.pending || running || !view.apiKey}
            onClick={() => update.run(startPincodeUpdate, "Update started.", () => setView(v => ({ ...v, job: { startedAt: Date.now(), done: 0, total: 0, error: null, finished: null, count: null } })))}>
            {running ? "Updating…" : "Update now"}
          </button>
          <update.Notice />
        </div>
        {job && (
          <p role="status" aria-live="polite" className={`rounded-xl border-2 border-ink px-3 py-2 text-[14px] font-bold ${job.error ? "bg-pink-tint" : job.finished ? "bg-blue-tint" : "bg-yellow-tint"}`}>
            {job.error ? job.error
              : job.finished ? `Done: ${(job.count ?? 0).toLocaleString("en-IN")} pincodes saved.`
              : job.total ? `Downloading… ${job.done.toLocaleString("en-IN")} of ${job.total.toLocaleString("en-IN")} post offices (${Math.floor((job.done / job.total) * 100)}%). You can leave this page; it carries on.`
              : "Starting the download…"}
          </p>
        )}
        <span className="meta">Takes a few minutes. Checkout keeps using the saved list until the new one is complete, and a failed download changes nothing.</span>
      </div>

      {/* the upload */}
      <div className="grid gap-2 border-t-2 border-ink pt-4">
        <p className="font-bold">Or upload the CSV</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className={`btn btn-outline cursor-pointer ${reading || upload.pending || running ? "pointer-events-none opacity-60" : ""}`}>
            {reading ? "Reading the file…" : upload.pending ? "Saving…" : "Choose CSV file"}
            <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" onChange={e => onFile(e.target.files?.[0])} />
          </label>
          <upload.Notice />
        </div>
        {fileError && <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-3 py-2 text-[14px] font-bold">{fileError}</p>}
        <span className="meta">The All India Pincode Directory CSV from data.gov.in. The file is read in your browser; only pincode, city and state are sent.</span>
      </div>
    </section>
  );
}
