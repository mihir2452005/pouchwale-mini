/**
 * The only artwork files we take: PDF, JPG and PNG. Checked in the browser when a file is picked, and again on the
 * server: by name when the upload starts, and by the file's own first bytes when they arrive (a renamed file is refused).
 */
const MIME = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" } as const;

/** for <input accept>: extensions for computers, MIME types so phones offer the right files */
export const ARTWORK_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

/** How much of the start of a file isArtwork needs. */
export const ARTWORK_HEAD = 1024;

/** The MIME type a file name stands for, or null when it is not a PDF, JPG or PNG. */
export function artworkMime(name: string): string | null {
  const m = /\.(pdf|jpe?g|png)$/i.exec(name.trim());
  return m ? MIME[m[1].toLowerCase() as keyof typeof MIME] : null;
}

/** Whether the first bytes of a file fit its MIME type. JPG and PNG are often named as each other: both are fine. */
export function isArtwork(mime: string | null, head: Uint8Array): boolean {
  const starts = (...b: number[]) => b.every((v, i) => head[i] === v);
  // a PDF may have a few bytes in front of its header
  if (mime === MIME.pdf) return String.fromCharCode(...head.subarray(0, ARTWORK_HEAD)).includes("%PDF-");
  if (mime === MIME.jpg || mime === MIME.png) return starts(0xff, 0xd8, 0xff) || starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  return false;
}
