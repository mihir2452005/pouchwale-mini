"use client";

import { useSyncExternalStore } from "react";
import { SIZES, type SizeId } from "@/lib/catalog";
import { useContent, useDims } from "@/content/SiteProvider";

/**
 * Whether this browser can draw 3D right now. "No" is often temporary (the graphics card was restarted, too many tabs
 * use it), so it is asked again after a while and when the visitor returns to the tab: the 3D pouch then takes the
 * place of its picture without a reload.
 */
let can: boolean | undefined;
let tries = 0, losses = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const WAIT = [1, 2, 4, 8, 15, 30]; // seconds

function probe() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // a browser allows only a few at a time: give this one back
    return !!gl;
  } catch { return false; }
}
function set(next: boolean) {
  if (can === next) return;
  can = next;
  listeners.forEach(l => l());
}
function again() {
  if (can !== false || losses > 2) return; // 3D that keeps failing stays a picture
  if (probe()) { tries = 0; set(true); } else plan();
}
function plan() {
  clearTimeout(timer);
  if (can === false && listeners.size && tries < WAIT.length) timer = setTimeout(again, WAIT[tries++] * 1000);
}
const back = () => { if (!document.hidden) again(); };

function subscribe(l: () => void) {
  if (!listeners.size) document.addEventListener("visibilitychange", back);
  listeners.add(l);
  plan();
  return () => {
    listeners.delete(l);
    if (!listeners.size) { document.removeEventListener("visibilitychange", back); clearTimeout(timer); }
  };
}

/** null on the server and during hydration, then whether this device can draw 3D */
export const useWebGL = () => useSyncExternalStore<boolean | null>(subscribe, () => (can ??= probe()), () => null);

/** For a canvas in use: when its 3D is taken away and not given back, the picture is shown instead of an empty box. */
export function watchContext(canvas: HTMLCanvasElement) {
  canvas.addEventListener("webglcontextlost", () => setTimeout(() => {
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!canvas.isConnected || (gl && !gl.isContextLost())) return; // the page has moved on, or 3D is back
    losses++; tries = 0;
    set(false);
    plan();
  }, 2500));
}

/**
 * The 3D pouch's picture, until the 3D is ready and for browsers that cannot draw it: same pouch, same place, same size.
 * It is the largest thing on the first screen, so it is fetched before the page's code. Phones get a smaller file.
 */
export function PouchPicture({ label, fit, className = "" }: { label: string; fit: number; className?: string }) {
  const side = `${fit * 100}%`;
  return (
    <div className={`flex items-center justify-center ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/pouch-hero.webp" srcSet="/brand/pouch-hero-480.webp 480w, /brand/pouch-hero.webp 733w" sizes="(max-width: 640px) 200px, 400px"
        fetchPriority="high" alt={label} draggable={false} style={{ width: side, height: side }} className="object-contain" />
    </div>
  );
}

/** The same for the interactive preview: the chosen size, or the customer's own artwork, and why it does not turn. */
export function Preview2D({ size = "m", front, back: rear, className = "" }: { size?: SizeId; front?: string | null; back?: string | null; className?: string }) {
  const { pouch3d, designer } = useContent();
  const dimsOf = useDims();
  const { w, h } = dimsOf(size);
  const tall = Math.pow(h / Math.max(...SIZES.map(s => dimsOf(s.id).h)), 0.55) * 100; // as in the 3D preview (Fitted)
  const art = [front, rear].filter((u): u is string => !!u);
  return (
    <div className={`relative ${className}`}>
      <div className="absolute inset-x-3 bottom-10 top-14 flex items-end justify-center gap-4">
        {art.length
          // eslint-disable-next-line @next/next/no-img-element
          ? art.map(u => <img key={u} src={u} alt={designer.viewerLabel} className="h-full min-w-0 object-contain" />)
          // eslint-disable-next-line @next/next/no-img-element
          : <img src="/brand/pouch-front.webp" alt={designer.viewerLabel} draggable={false} style={{ height: `${tall}%`, aspectRatio: `${w} / ${h}` }} />}
      </div>
      <p className="absolute inset-x-3 bottom-2 text-center text-[11px] font-semibold text-ink"><span className="inline-block rounded-full bg-white px-2.5 py-0.5">{pouch3d.no3dTitle} - {pouch3d.no3dBody}</span></p>
    </div>
  );
}
