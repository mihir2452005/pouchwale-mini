"use client";

import { useEffect, useRef, useState } from "react";
import { drawPicture, MAX_BADGE, MAX_LINE, PICTURE_CHOICES, PICTURE_H, PICTURE_TIME, PICTURE_W, SPEED, type Picture } from "@/lib/email-picture";

type Draw = (t: number, p: Picture) => void;

/** The moving picture of an email with everything that can be changed on it. `onStill` gets the finished picture, for the email beside it. */
export function MovingPicture({ p, set, logo, label, onStill }: { p: Picture; set: (patch: Partial<Picture>) => void; logo: string; label: string; onStill: (src: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draw, setDraw] = useState<{ at: Draw } | null>(null);
  const [plays, setPlays] = useState(0);
  const last = useRef("");

  useEffect(() => {
    let gone = false;
    const ctx = canvas.current!.getContext("2d")!;
    const family = getComputedStyle(canvas.current!).getPropertyValue("--font-mada") || "Mada, sans-serif";
    const img = new Image();
    img.src = logo;
    // a missing font or logo still shows the rest
    Promise.allSettled([img.decode(), document.fonts.load(`900 40px ${family}`)]).then(([loaded]) => {
      if (gone) return;
      const size = loaded.status === "fulfilled" ? { width: img.naturalWidth, height: img.naturalHeight } : { width: 3, height: 1 };
      const shown = { ...size, draw: (x: number, y: number, w: number, h: number) => { if (loaded.status === "fulfilled") ctx.drawImage(img, x, y, w, h); } };
      setDraw({ at: (t, pic) => drawPicture(ctx, t, pic, shown, family) });
    });
    return () => { gone = true; };
  }, [logo]);

  useEffect(() => {
    if (!draw) return;
    draw.at(PICTURE_TIME, p);
    onStill(canvas.current!.toDataURL("image/png"));
    // it plays when its look changes or Play is pressed; typing only changes the words
    const look = [p.text, p.tag, p.speed, p.pouch, p.back, plays].join();
    if (look === last.current) return;
    last.current = look;
    if (!plays && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = performance.now();
    let frame = requestAnimationFrame(function next(now) {
      const t = Math.min(PICTURE_TIME, Math.max(0, now - from) / 1000 * SPEED[p.speed]);
      draw.at(t, p);
      if (t < PICTURE_TIME) frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onStill only stores what it is given
  }, [draw, p, plays]);

  const words = (key: "line1" | "line2" | "badge", name: string, max: number) => (
    <label className="grid gap-1"><span className="field-label">{name}</span>
      <input className="field" maxLength={max} value={p[key]} onChange={e => set({ [key]: e.target.value })} /></label>
  );
  const pick = (key: "text" | "tag" | "speed", name: string) => (
    <label className="grid gap-1"><span className="field-label">{name}</span>
      <select className="field" value={p[key]} onChange={e => set({ [key]: e.target.value } as Partial<Picture>)}>
        {Object.entries(PICTURE_CHOICES[key]).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select></label>
  );
  const colour = (key: "pouch" | "back", name: string) => (
    <fieldset className="min-w-0">
      <legend className="field-label">{name}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {Object.entries(PICTURE_CHOICES[key]).map(([v, n]) => (
          <label key={v} title={n} className="relative block size-11 cursor-pointer rounded-full border-2 border-ink has-checked:ring-4 has-checked:ring-ink has-checked:ring-offset-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-4 has-focus-visible:outline-pink" style={{ background: v }}>
            <input type="radio" className="absolute inset-0 size-full cursor-pointer opacity-0" name={`${label} ${key}`} aria-label={n} checked={p[key] === v} onChange={() => set({ [key]: v } as Partial<Picture>)} />
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-xl border-2 border-ink p-4">
      <legend className="px-1 font-bold">Moving picture</legend>
      <canvas ref={canvas} width={PICTURE_W} height={PICTURE_H} role="img" aria-label={`Moving picture: ${label}`} className="block h-auto w-full rounded-xl border-2 border-ink" />
      <button type="button" className="btn btn-outline justify-self-start" onClick={() => setPlays(n => n + 1)}>Play again</button>
      <div className="grid gap-3 sm:grid-cols-2">{words("line1", "Headline, line 1", MAX_LINE)}{words("line2", "Headline, line 2", MAX_LINE)}</div>
      {words("badge", "Badge (empty: no badge)", MAX_BADGE)}
      <div className="grid gap-3 sm:grid-cols-2">{pick("text", "Headline moves")}{pick("tag", "Badge moves")}{pick("speed", "Speed")}</div>
      <div className="grid gap-3 sm:grid-cols-2">{colour("pouch", "Pouch colour")}{colour("back", "Background colour")}</div>
      <span className="meta">A short headline looks best: a long one gets smaller letters. Some mail apps (Outlook on a computer) show the finished picture without the movement.</span>
    </fieldset>
  );
}
