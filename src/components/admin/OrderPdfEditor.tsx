"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Section } from "@/content/fields";
import ContentEditor from "./ContentEditor";

type Values = Record<string, unknown>;

type Kind = "orderPdf" | "kitPdf";
const COLOURS = "Text on a colour turns black or white by itself, so it stays readable.";
const KINDS: Record<Kind, { groups: { title: string; help?: string; fields: string[] }[]; sample: string; samples: [number, string][]; first: number }> = {
  kitPdf: {
    sample: "Sample request", samples: [[2, "Shipping paid"], [1, "Free shipping"]], first: 2,
    groups: [
      { title: "Top of the pouch", fields: ["headline", "stamp", "ref", "date", "product"] },
      { title: "Colours", help: COLOURS, fields: ["colorBackground", "colorTop", "colorCards", "colorAccent"] },
      { title: "In the kit", help: "The three things in the kit are the ones on the website: change them in Website content → Slide 2: free sample kit.", fields: ["kitTitle"] },
      { title: "Address and price", fields: ["deliverTo", "kitLine", "shipping", "free", "total", "totalPaid"] },
      { title: "What happens next", fields: ["nextTitle", "button", "steps"] },
      { title: "Small print", fields: ["note"] },
    ],
  },
  orderPdf: {
    sample: "Sample order", samples: [[1, "1 pouch"], [2, "2 pouches"], [4, "4 pouches"], [12, "12 pouches"]], first: 2,
    groups: [
      { title: "Top of the pouch", fields: ["headline", "stamp", "orderNo", "date", "payment"] },
      { title: "Colours", help: COLOURS, fields: ["colorBackground", "colorTop", "colorTable", "colorAccent"] },
      { title: "Items", fields: ["item", "quantity", "rate", "amount", "designOne", "designMany", "detail"] },
      { title: "Address and total", fields: ["deliverTo", "gstin", "subtotal", "gst", "shipping", "free", "total"] },
      { title: "What happens next", fields: ["nextTitle", "button", "steps"] },
      { title: "Small print", fields: ["note", "page"] },
    ],
  },
};

/** Admin → Order PDF and Sample kit PDF: the wording and colours, with the real PDF of a made-up order or request beside them, redrawn while typing. */
export default function OrderPdfEditor({ kind = "orderPdf", section, initial, canUpload, live, tokens }: { kind?: Kind; section: Section; initial: Values; canUpload: boolean; live: Values; tokens: Record<string, string> }) {
  const [values, setValues] = useState(initial);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Preview kind={kind} values={values} />
      <div className="min-w-0 xl:order-first">
        <ContentEditor sectionKey={kind} section={section} initial={initial} canUpload={canUpload} groups={KINDS[kind].groups} onValues={setValues} live={live} tokens={tokens}
          savedText="Draft saved. Publish it to put it in customers’ emails." />
      </div>
    </div>
  );
}

function Preview({ kind, values }: { kind: Kind; values: Values }) {
  const { sample, samples, first } = KINDS[kind];
  const [items, setItems] = useState(first);
  const [state, setState] = useState<{ url: string | null; pages: number; error: string | null; busy: boolean }>({ url: null, pages: 0, error: null, busy: true });
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = new AbortController();
    // wait for a pause in the typing
    const timer = setTimeout(async () => {
      setState(s => ({ ...s, busy: true }));
      try {
        const res = await fetch("/api/v1/admin/order-pdf", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pdf: kind, values, items }), signal: stop.signal,
        });
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "The preview could not be made. Try again.");
        const data = await res.arrayBuffer();
        const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"; // copied from pdfjs-dist on install (see package.json)
        const task = pdfjs.getDocument({ data: new Uint8Array(data) });
        const doc = await task.promise;
        const pages: HTMLCanvasElement[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width; canvas.height = viewport.height;
          canvas.className = "block w-full rounded-lg border-2 border-ink";
          canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `Page ${n} of the sample PDF`);
          // "print": drawn at once, not only while the tab is on screen
          await page.render({ canvas, viewport, intent: "print" }).promise;
          pages.push(canvas);
        }
        await task.destroy();
        if (stop.signal.aborted) return URL.revokeObjectURL(url);
        // the old pages stay until the new ones are ready, so the preview never blinks
        holder.current?.replaceChildren(...pages);
        setState(s => { if (s.url) URL.revokeObjectURL(s.url); return { url, pages: pages.length, error: null, busy: false }; });
      } catch (err) {
        if (!stop.signal.aborted) setState(s => ({ ...s, busy: false, error: err instanceof Error ? err.message : "The preview could not be made." }));
      }
    }, 400);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [kind, values, items]);

  return (
    <section aria-label="Preview" className="stamp min-w-0 p-5 md:p-6 xl:sticky xl:top-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="pw-h4 mr-auto">Preview</h2>
        <label className="flex items-center gap-2 text-[14px] font-bold">{sample}
          <select className="field !w-auto !py-2 !pl-3 !pr-2" value={items} onChange={e => setItems(Number(e.target.value))}>
            {samples.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
          </select>
        </label>
        {state.url && <a href={state.url} target="_blank" rel="noopener" className="btn btn-outline"><ExternalLink size={16} strokeWidth={2.4} aria-hidden /> Open PDF</a>}
      </div>
      <p role="status" className="meta mb-3">{state.busy ? "Updating…" : state.error ?? `Made-up details. ${state.pages === 1 ? "1 page." : `${state.pages} pages.`}`}</p>
      <div ref={holder} className="grid gap-4 xl:max-h-[calc(100dvh-190px)] xl:overflow-y-auto" />
    </section>
  );
}
