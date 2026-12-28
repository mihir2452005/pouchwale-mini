/** One picture per page of our design, made in the designer's browser: what the customer looks at before approving. */
const LONG = 1600, MAX_BYTES = 1_450_000, MAX_PAGES = 6;

async function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const q of [0.88, 0.75, 0.6, 0.45]) {
    const b = await new Promise<Blob | null>(res => canvas.toBlob(res, "image/jpeg", q));
    if (b && b.size <= MAX_BYTES) return b;
  }
  throw new Error("This design is too detailed to show to the customer. Save it again as a PDF with smaller pictures and upload that.");
}

function sheet(w: number, h: number) {
  const scale = LONG / Math.max(w, h), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx, scale };
}

export async function drawDesign(files: File[]): Promise<Blob[]> {
  const out: Blob[] = [];
  for (const file of files) {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"; // copied from pdfjs-dist on install (see package.json)
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: "/pdfjs/", useWasm: false });
    try {
      const doc = await task.promise.catch(err => {
        throw new Error((err as Error)?.name === "PasswordException" ? `${file.name} has a password. Save it without one.` : `${file.name} can’t be shown. It may be damaged.`);
      });
      if (doc.numPages + out.length > MAX_PAGES) throw new Error(`The design has more than ${MAX_PAGES} pages. The customer has to see every page, so upload at most ${MAX_PAGES}.`);
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
        // Illustrator's stand-in page when a file was saved without its PDF part: the customer must never approve that
        const words = (await page.getTextContent()).items.map(i => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ");
        if (words.includes("saved without PDF Content")) throw new Error(`${file.name} has no PDF inside. In Illustrator, save it with “Create PDF Compatible File” on, or as a PDF.`);
        const { canvas, scale } = sheet(base.width, base.height);
        await page.render({ canvas, viewport: page.getViewport({ scale }), intent: "print", annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
        page.cleanup();
        out.push(await jpeg(canvas));
      }
    } finally { void task.destroy(); }
  }
  return out;
}
