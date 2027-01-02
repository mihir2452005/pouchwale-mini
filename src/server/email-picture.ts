import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq, notInArray } from "drizzle-orm";
import { createCanvas, GifEncoder, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { drawPicture, PICTURE_H as H, PICTURE_TIME, PICTURE_W as W, SPEED, type Picture } from "@/lib/email-picture";
import { getDb, schema } from "./db";
import { log } from "./errors";

/**
 * The moving pictures of the customer emails as GIFs (mail apps show nothing else that moves). Drawing one takes a few
 * seconds on a small server, so each is drawn once and kept in the database (`email_pictures`), under a name made from
 * what is on it. A change in Admin makes another one.
 */

/** Goes up when drawPicture() changes, so the kept pictures are drawn again. */
const DRAWING = 1;
/** The logo on it: one uploaded in the admin (PNG or JPEG), or null for ours. */
type Logo = { id: string; data: Buffer } | null;

const idOf = (p: Picture, logo: Logo) => createHash("sha256")
  .update(JSON.stringify([DRAWING, logo?.id ?? "", p.line1, p.line2, p.badge, p.text, p.tag, p.speed, p.pouch, p.back])).digest("hex").slice(0, 32);

let fonts = false;
function loadFonts() {
  if (fonts) return;
  for (const [file, name] of [["Mada_900Black", "Mada"], ["NotoSansGujarati_700Bold", "Noto Gujarati"], ["NotoSansDevanagari_700Bold", "Noto Devanagari"]])
    GlobalFonts.registerFromPath(join(process.cwd(), "assets/pdf", `${file}.ttf`), name);
  fonts = true;
}

const breathe = () => new Promise(done => setImmediate(done));

/** The finished picture comes first: some mail apps (Outlook on a computer) show only that one. */
export async function makeGif(p: Picture, logo: Logo): Promise<Buffer> {
  loadFonts();
  const img = await loadImage(logo?.data ?? await readFile(join(process.cwd(), "public/brand/logo-full-pink.svg")));
  const canvas = createCanvas(W, H), ctx = canvas.getContext("2d"), gif = new GifEncoder(W, H, { repeat: 0, quality: 10 });
  const shown = { width: img.width, height: img.height, draw: (x: number, y: number, w: number, h: number) => ctx.drawImage(img, x, y, w, h) };
  let before: Uint32Array | null = null;
  const add = (t: number, delay: number) => {
    drawPicture(ctx as unknown as CanvasRenderingContext2D, t, p, shown, `Mada, "Noto Gujarati", "Noto Devanagari"`);
    const d = ctx.getImageData(0, 0, W, H).data, now = new Uint32Array(d.buffer, d.byteOffset, d.length / 4);
    // only the part that changed, which keeps the file small
    let left = 0, right = W - 1, top = 0, bottom = H - 1;
    if (before) {
      left = W; right = 0; top = H; bottom = 0;
      for (let i = 0; i < now.length; i++) if (now[i] !== before[i]) {
        const x = i % W, y = (i / W) | 0;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
      if (left > right) left = right = top = bottom = 0;
    }
    const w = right - left + 1, h = bottom - top + 1;
    gif.addFrame(new Uint8Array(ctx.getImageData(left, top, w, h).data), w, h, { delay, left, top });
    before = now;
  };
  const end = PICTURE_TIME, step = 0.05 * SPEED[p.speed];
  add(end, 900);
  for (let t = 0; t <= end; t += step) { add(t, 50); await breathe(); } // others are served in between
  add(end, 6000);
  return gif.finish();
}

/** The pictures used since the server started; also keeps two emails at once from drawing the same one twice. */
const kept = new Map<string, Promise<Buffer>>();

/** The GIF of this picture, or null when it can't be made: the email goes with its headline as words. */
export async function emailPicture(p: Picture, logo: Logo): Promise<Buffer | null> {
  const id = idOf(p, logo), t = schema.emailPictures;
  const found = kept.get(id) ?? (async () => {
    const [row] = await getDb().select({ data: t.data }).from(t).where(eq(t.id, id)).limit(1);
    if (row) return row.data;
    const data = await makeGif(p, logo);
    await getDb().insert(t).values({ id, data }).onConflictDoNothing();
    return data;
  })();
  kept.set(id, found);
  try { return await found; } catch (err) {
    kept.delete(id);
    log("warn", "the moving picture of an email could not be made", { err: String(err) });
    return null;
  }
}

/** Makes the pictures ready before an email needs them, and drops the ones no email uses any more. */
export async function readyPictures(pictures: Picture[], logo: Logo) {
  for (const p of pictures) await emailPicture(p, logo);
  const used = pictures.map(p => idOf(p, logo)), t = schema.emailPictures;
  for (const id of kept.keys()) if (!used.includes(id)) kept.delete(id);
  await getDb().delete(t).where(notInArray(t.id, used));
}
