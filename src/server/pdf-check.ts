import "server-only";
import { promisify } from "node:util";
import { inflate } from "node:zlib";
import type { ArtworkRisk } from "@/lib/artwork-risks";

/**
 * Looks inside a customer's PDF for things artwork never needs: scripts, commands that open programs, files hidden
 * inside, forms that send data. The file is only read as bytes, never opened or run.
 *
 * A PDF names such things with words like /JavaScript. They stand either in the open or inside packed "object
 * streams", which are unpacked here (with a ceiling, so a small file can't unpack into gigabytes). Letters of a name may be
 * written as #4A, so those are turned back first. What can't be unpacked is reported as not checked, never as fine.
 * /OpenAction alone is left out: design programs use it to choose the page shown first.
 */
const NAMES: [ArtworkRisk, RegExp][] = [
  ["script", /\/JavaScript(?![A-Za-z0-9])/],
  ["launch", /\/(Launch|GoToE)(?![A-Za-z0-9])/],
  ["files", /\/EmbeddedFiles?(?![A-Za-z0-9])/],
  ["send", /\/(SubmitForm|ImportData)(?![A-Za-z0-9])/],
  ["media", /\/(RichMedia(?![A-Za-z0-9])|XFA\s*(\[|\d+\s+\d+\s+R))/],
  ["locked", /\/Encrypt(?![A-Za-z0-9])/],
];
const WINDOW = 1 << 20;
/** longer than the longest name above with every letter written as #xx */
const OVERLAP = 128;
const DICT = 4096;
const UNPACK_ONE = 16 << 20, UNPACK_ALL = 64 << 20;
/** more than any real artwork has; a file made of nothing else would keep the server busy */
const STREAMS_MAX = 50_000, PACKED_MAX = 5_000;
/** off the main thread, so visitors are served meanwhile */
const unpack = promisify<Buffer, { maxOutputLength: number }, Buffer>(inflate);

const plainNames = (s: string) => (s.includes("#") ? s.replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))) : s);
const breathe = () => new Promise<void>(r => setImmediate(r));

export async function checkPdf(pdf: Buffer): Promise<ArtworkRisk[]> {
  const found = new Set<ArtworkRisk>();
  let packed = 0; // object streams named in the file
  const read = async (b: Buffer, outer: boolean) => {
    for (let at = 0; at < b.length; at += WINDOW) {
      const text = plainNames(b.toString("latin1", at, Math.min(b.length, at + WINDOW + OVERLAP)));
      for (const [risk, re] of NAMES) if (!found.has(risk) && re.test(text)) found.add(risk);
      // a name cut by the edge may be counted twice: then the file is called "not checked fully", never the reverse
      if (outer) packed += text.match(/\/ObjStm(?![A-Za-z0-9])/g)?.length ?? 0;
      await breathe(); // other visitors are served in between
    }
  };
  await read(pdf, true);

  let opened = 0, unpacked = 0, streams = 0;
  for (let at = pdf.indexOf("stream"); at >= 0; at = pdf.indexOf("stream", at + 6)) {
    if (at >= 3 && pdf.toString("latin1", at - 3, at) === "end") continue;
    if (++streams > STREAMS_MAX) { found.add("unread"); break; }
    if (streams % 200 === 0) await breathe();
    // the stream's own description stands right in front of it, after "obj"
    const before = plainNames(pdf.toString("latin1", Math.max(0, at - DICT), at));
    const dict = before.slice(before.lastIndexOf("obj") + 1);
    const named = /\/ObjStm(?![A-Za-z0-9])/.test(dict);
    if (!named && !(/\/First\s*\d/.test(dict) && /\/N\s*\d/.test(dict))) continue;
    if (named && ++opened > PACKED_MAX) { found.add("unread"); break; }
    const filter = /\/Filter\s*(\[[^\]]*\]|\/\w+|\d+)/.exec(dict)?.[1];
    if (!filter) { if (/\/Filter/.test(dict)) found.add("unread"); continue; } // not packed: read above already
    const only = filter.replace(/[[\]\s]/g, "");
    if (!["/FlateDecode", "/Fl"].includes(only) || /\/Predictor\s*([2-9]|1\d|\d+\s+\d+\s+R)/.test(dict) || unpacked >= UNPACK_ALL) { found.add("unread"); continue; }
    let start = at + 6;
    if (pdf[start] === 13) start++;
    if (pdf[start] === 10) start++;
    try {
      // unpacking stops by itself at the end of the packed data, whatever length the file claims
      const inner = await unpack(pdf.subarray(start), { maxOutputLength: UNPACK_ONE });
      unpacked += inner.length;
      await read(inner, false);
    } catch (err) {
      found.add("unread");
      // made to unpack into far more than any artwork needs: the rest is not tried
      if ((err as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") break;
    }
  }
  if (packed > opened) found.add("unread");
  // a protected file's packed parts can't be opened: one reason is enough
  if (found.has("locked")) found.delete("unread");
  return [...found];
}
