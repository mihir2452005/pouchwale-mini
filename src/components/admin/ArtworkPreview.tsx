"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X, ZoomIn, ZoomOut } from "lucide-react";
import { maybePdf } from "@/lib/artwork-types";

type Previewed = { id: string; name: string; size: number; mime: string };
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_PAGES = 10;
/** longest side a page is drawn at: sharp enough to check small print when zoomed in */
const LONGEST = 3000;
const ZOOMS = [1, 1.5, 2, 3, 4];

/**
 * Safe preview: the file is drawn as a picture inside this page, so nothing is saved on or opened by the computer. A PDF (or
 * the PDF inside an Illustrator file) is drawn by PDF.js, which shows only what is printed on the page; scripts, attachments and commands in it are never run.
 */
export function ArtworkPreview({ file, onClose }: { file: Previewed; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), holder = useRef<HTMLDivElement>(null);
  const tooBig = file.size > MAX_BYTES;
  const [note, setNote] = useState(tooBig ? "This file is too big to preview. Download it to check it." : "Opening…");
  const [zoom, setZoom] = useState(0);

  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    if (tooBig) return;
    const stop = new AbortController();
    let url: string | null = null, end: (() => void) | null = null;
    // at 100% a whole page fits the window (its shape is --r, the zoom --z)
    const show = (el: HTMLElement, label: string, ratio: number) => {
      el.className = "mx-auto mb-4 block h-auto max-w-none border-2 border-ink bg-white";
      el.style.width = "calc(min(100cqw, 98cqh * var(--r)) * var(--z))";
      el.style.setProperty("--r", String(ratio));
      if (el instanceof HTMLImageElement) el.alt = label; else { el.setAttribute("role", "img"); el.setAttribute("aria-label", label); }
      holder.current?.append(el);
    };
    (async () => {
      const res = await fetch(`/api/v1/admin/artwork/${file.id}?view=1`, { signal: stop.signal });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "The file could not be opened. Try again.");
      const data = await res.arrayBuffer();
      if (stop.signal.aborted) return;
      if (!maybePdf(file.mime)) {
        const img = new Image();
        img.src = url = URL.createObjectURL(new Blob([data], { type: file.mime }));
        await img.decode().catch(() => { throw new Error("This picture can’t be shown. It may be damaged."); });
        if (stop.signal.aborted) return;
        show(img, file.name, img.naturalWidth / img.naturalHeight);
        return setNote(`${img.naturalWidth.toLocaleString("en-IN")} × ${img.naturalHeight.toLocaleString("en-IN")} pixels.`);
      }
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"; // copied from pdfjs-dist on install (see package.json)
      const task = pdfjs.getDocument({ data: new Uint8Array(data), wasmUrl: "/pdfjs/", useWasm: false });
      end = () => void task.destroy();
      if (stop.signal.aborted) return end();
      const doc = await task.promise.catch(err => {
        if (file.mime !== "application/pdf") throw new Error("This Illustrator file can’t be shown here. Download it and open it in Illustrator.");
        throw new Error((err as Error)?.name === "PasswordException" ? "This PDF has a password, so it can’t be shown. Ask the customer for one without a password." : "This PDF can’t be shown. It may be damaged.");
      });
      const pages = Math.min(MAX_PAGES, doc.numPages);
      for (let n = 1; n <= pages; n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: LONGEST / Math.max(base.width, base.height) });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width; canvas.height = viewport.height;
        // "print": drawn at once, not only while the tab is on screen
        await page.render({ canvas, viewport, intent: "print", annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
        page.cleanup();
        if (stop.signal.aborted) return;
        show(canvas, `Page ${n} of ${file.name}`, canvas.width / canvas.height);
        setNote(n < pages ? `Drawing page ${n + 1} of ${pages}…` : `${doc.numPages === 1 ? "1 page" : `${doc.numPages} pages`}${doc.numPages > pages ? `, the first ${pages} shown` : ""}.`);
      }
    })().catch(err => { if (!stop.signal.aborted) setNote(err instanceof Error ? err.message : "The file could not be opened. Try again."); });
    return () => { stop.abort(); end?.(); if (url) URL.revokeObjectURL(url); };
  }, [file, tooBig]);

  return (
    <dialog ref={box} onClose={onClose} aria-label={`Preview of ${file.name}`}
      className="m-auto h-[94dvh] w-[96vw] max-w-[1200px] rounded-xl border-2 border-ink bg-white p-0 text-ink backdrop:bg-ink/60">
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b-2 border-ink px-4 py-3">
          <div className="min-w-0 flex-1 basis-[200px]">
            <p className="break-all font-extrabold">{file.name}</p>
            <p role="status" className="meta">{note} Colours are approximate.</p>
          </div>
          <button type="button" className="btn btn-outline !p-2.5" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0, z - 1))}><ZoomOut size={18} strokeWidth={2.4} aria-hidden /></button>
          <span className="meta w-12 text-center tabular-nums">{ZOOMS[zoom] * 100}%</span>
          <button type="button" className="btn btn-outline !p-2.5" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(ZOOMS.length - 1, z + 1))}><ZoomIn size={18} strokeWidth={2.4} aria-hidden /></button>
          <button type="button" className="btn btn-outline !p-2.5" aria-label="Close preview" onClick={() => box.current?.close()}><X size={18} strokeWidth={2.4} aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4" style={{ containerType: "size" }} tabIndex={0} role="group" aria-label="Artwork">
          <div ref={holder} className="w-fit min-w-full" style={{ "--z": ZOOMS[zoom] } as CSSProperties} />
        </div>
      </div>
    </dialog>
  );
}
