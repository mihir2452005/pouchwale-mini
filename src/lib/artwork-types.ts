/**
 * The only artwork files we take: PDF, CDR (CorelDRAW) and AI (Adobe Illustrator). Checked in the browser when a file is
 * picked, and again on the server: by name when the upload starts, and by the file's own first bytes when they arrive
 * (a renamed file is refused).
 */
const MIME = { pdf: "application/pdf", cdr: "application/vnd.corel-draw", ai: "application/illustrator" } as const;

/** for <input accept>. No made-up MIME types: phones and computers know .cdr and .ai by the extension, if at all. */
export const ARTWORK_ACCEPT = ".pdf,.cdr,.ai,application/pdf";

/** How much of the start of a file isArtwork needs. */
export const ARTWORK_HEAD = 1024;

/** The MIME type a file name stands for, or null when it is not a PDF, CDR or AI. */
export function artworkMime(name: string): string | null {
  const m = /\.(pdf|cdr|ai)$/i.exec(name.trim());
  return m ? MIME[m[1].toLowerCase() as keyof typeof MIME] : null;
}

const textOf = (head: Uint8Array) => String.fromCharCode(...head.subarray(0, ARTWORK_HEAD));
/** A PDF may have a few bytes in front of its header. Illustrator files since version 9 are PDFs inside. */
export const isPdfInside = (head: Uint8Array) => textOf(head).includes("%PDF-");

/** Whether the first bytes of a file fit its MIME type. */
export function isArtwork(mime: string | null, head: Uint8Array): boolean {
  if (mime === MIME.pdf) return isPdfInside(head);
  const s = textOf(head);
  // up to version 8, Illustrator wrote PostScript that names it near the top
  if (mime === MIME.ai) return isPdfInside(head) || (s.startsWith("%!PS-Adobe") && s.includes("Adobe Illustrator"));
  // CorelDRAW up to X3: a RIFF file of type CDR; since X4: a ZIP that says it is Corel's, or holds Corel's drawing
  if (mime === MIME.cdr) return /^RIF[FX][\s\S]{4}CDR/i.test(s) || (s.startsWith("PK\x03\x04") && /vnd\.corel\.|content\/(riffdata\.cdr|root\.dat)/i.test(s));
  return false;
}

/** Our own design (Admin -> Artwork): only files that can be drawn, because the customer has to see it to approve it. */
export const DESIGN_ACCEPT = ".pdf,.ai,application/pdf";
export const isDesign = (name: string) => maybePdf(artworkMime(name) ?? "");
/** The pictures of our design are made as JPG in the designer's browser. */
export const isJpeg = (head: Uint8Array) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;

/** May hold a PDF, which can be drawn and checked. A CDR never does. */
export const maybePdf = (mime: string) => mime === MIME.pdf || mime === MIME.ai;
/** Whether Admin can show the file. Orders from before keep their JPG and PNG files, which still can be. */
export const canShow = (mime: string) => maybePdf(mime) || mime.startsWith("image/");
