"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Send, Upload } from "lucide-react";
import { finishDesignUpload, startDesignUpload } from "@/app/admin/actions";
import { ARTWORK_HEAD, DESIGN_ACCEPT, isDesign, isPdfInside } from "@/lib/artwork-types";
import { drawDesign } from "./draw-design";

type Ready = { files: File[]; pages: Blob[]; urls: string[] };

/** The designer uploads the version in the company format; it shows exactly what the customer will see before it is sent. */
export function DesignUpload({ orderId, slot, again }: { orderId: string; slot: number; again: boolean }) {
  const router = useRouter();
  const [ready, setReady] = useState<Ready | null>(null);
  const [state, setState] = useState<{ busy?: string; error?: string; done?: string }>({});
  const urls = useRef<string[]>([]);
  const free = () => { urls.current.forEach(u => URL.revokeObjectURL(u)); urls.current = []; };
  useEffect(() => free, []);

  const choose = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    free(); setReady(null);
    if (files.length > 2) return setState({ error: "Choose one file, or a front and a back." });
    setState({ busy: "Reading the design…" });
    try {
      for (const f of files) {
        if (!isDesign(f.name) || !isPdfInside(new Uint8Array(await f.slice(0, ARTWORK_HEAD).arrayBuffer()))) throw new Error(`${f.name} can’t be used. Upload a PDF, or an AI file saved with “Create PDF Compatible File” on.`);
      }
      const pages = await drawDesign(files);
      urls.current = pages.map(p => URL.createObjectURL(p));
      setReady({ files, pages, urls: urls.current });
      setState({});
    } catch (e) { setState({ error: e instanceof Error ? e.message : "This file could not be read." }); }
  };

  const send = async () => {
    if (!ready) return;
    setState({ busy: "Sending 0%" });
    try {
      const start = await startDesignUpload({ orderId, slot, files: ready.files.map(f => ({ name: f.name, size: f.size })), previews: ready.pages.map(p => p.size) });
      if (!start.ok) throw new Error(start.error);
      const jobs = [...start.files.map((f, i) => ({ ...f, data: ready.files[i] as Blob })), ...start.previews.map((f, i) => ({ ...f, data: ready.pages[i] }))];
      const total = jobs.reduce((n, x) => n + x.data.size, 0);
      let sent = 0;
      for (const x of jobs) for (let part = 0; part < x.parts; part++) {
        const body = x.data.slice(part * start.partBytes, (part + 1) * start.partBytes);
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          const r = await fetch(`/api/v1/admin/proof/${x.id}/${part}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } }).catch(() => null);
          ok = !!r?.ok;
          if (r && r.status >= 400 && r.status < 500 && r.status !== 429) break; // refused: retrying won't help
          if (!ok) await new Promise(res => setTimeout(res, 800 * (attempt + 1)));
        }
        if (!ok) throw new Error("The upload stopped. Check the connection and try again.");
        sent += body.size;
        setState({ busy: `Sending ${Math.min(99, Math.round((sent / total) * 100))}%` });
      }
      const end = await finishDesignUpload(orderId, start.files.map(f => f.id), start.previews.map(f => f.id));
      if (!end.ok) throw new Error(end.error);
      free(); setReady(null);
      setState({ done: end.message });
      router.refresh();
    } catch (e) { setState({ error: e instanceof Error ? e.message : "Couldn’t reach the site. Try again." }); }
  };

  return (
    <div className="mt-4 rounded-xl border-2 border-dashed border-ink bg-yellow-tint p-4">
      <p className="font-extrabold">{again ? "Send a new version of our design" : "Upload our design in the company format"}</p>
      <p className="meta mt-1">One PDF or AI file with every side, or two files: front and back. The customer sees it in Your orders and approves it there.</p>
      <label className={`btn btn-outline mt-3 cursor-pointer ${state.busy ? "pointer-events-none opacity-60" : ""}`}>
        <Upload size={16} strokeWidth={2.4} aria-hidden /> {ready ? "Choose another file" : "Choose the file"}
        <input type="file" multiple accept={DESIGN_ACCEPT} className="sr-only" disabled={!!state.busy} onChange={e => { void choose(e.target.files); e.target.value = ""; }} />
      </label>
      {ready && (
        <>
          <p className="meta mt-4">{ready.files.map(f => f.name).join(" and ")}. The customer sees {ready.pages.length === 1 ? "this page" : `these ${ready.pages.length} pages`}:</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to optimise */}
            {ready.urls.map((u, i) => <img key={u} src={u} alt={`Page ${i + 1} of our design`} className="max-h-[260px] max-w-full rounded-lg border-2 border-ink bg-white object-contain" />)}
          </div>
          <button type="button" className="btn btn-pink mt-4" disabled={!!state.busy} onClick={send}><Send size={16} strokeWidth={2.4} aria-hidden /> Send to the customer</button>
        </>
      )}
      {(state.busy || state.done) && <p role="status" className="mt-3 font-bold">{state.busy ?? state.done}</p>}
      {state.error && <p role="alert" className="mt-3 flex items-start gap-2 font-bold"><CircleAlert size={17} strokeWidth={2.6} aria-hidden className="mt-0.5 shrink-0" />{state.error}</p>}
    </div>
  );
}
