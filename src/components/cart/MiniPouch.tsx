"use client";

import { useId } from "react";
import { useContent, useFill } from "@/content/SiteProvider";

/**
 * A small flat drawing of the sample pouch (the yellow one from the 3D preview) for the cart's boxes: a zipper with its
 * slider when the design has one, a shine when it is gloss, and a little smaller or bigger with the size.
 */
const SCALE = { s: 0.8, m: 0.9, l: 1 } as const;
/** a straight sealed top, sides easing out to a wider, rounded standing base */
const BODY = "M13 5H47Q48.5 5 48.6 6.6L51 66Q51.2 71 46.5 72.6Q30 77 13.5 72.6Q8.8 71 9 66L11.4 6.6Q11.5 5 13 5Z";
const INK = "var(--pw-ink)";

/** sunburst behind the brand name: every other 1/16 turn, as ready-made numbers so server and browser agree */
const RAYS = Array.from({ length: 16 }, (_, i) => {
  const at = (a: number) => `${(30 + 80 * Math.cos(a)).toFixed(1)} ${(36 + 80 * Math.sin(a)).toFixed(1)}`;
  const a = (i * Math.PI) / 8;
  return `M30 36L${at(a)}L${at(a + 0.2)}Z`;
}).join("");
const SEAM = Array.from({ length: 11 }, (_, i) => `M${15 + i * 3} 6V10.6`).join("");

const spark = (x: number, y: number, r: number) => {
  const q = r * 0.18;
  return `M${x} ${y - r}Q${x + q} ${y - q} ${x + r} ${y}Q${x + q} ${y + q} ${x} ${y + r}Q${x - q} ${y + q} ${x - r} ${y}Q${x - q} ${y - q} ${x} ${y - r}Z`;
};

export default function MiniPouch({ zipper, finish, size, className = "" }: {
  zipper: boolean; finish: "matte" | "gloss"; size: "s" | "m" | "l"; className?: string;
}) {
  const clip = useId();
  // the same word as on the 3D pouch (Admin → Website content → 3D pouch words); a longer one is set smaller to fit
  const brand = useFill()(useContent().pouch3d.brand).toUpperCase();
  return (
    <svg viewBox="5 2 50 76" aria-hidden className={className} shapeRendering="geometricPrecision">
      <defs><clipPath id={clip}><path d={BODY} /></clipPath></defs>
      <g transform={`translate(30 76) scale(${SCALE[size] ?? 1}) translate(-30 -76)`}>
        <g clipPath={`url(#${clip})`}>
          <rect width="60" height="80" fill="var(--pw-yellow)" />
          <path d={RAYS} fill="var(--pw-yellow-tint)" />
          {/* the right side falls into shade, so the pouch looks filled */}
          <path d="M42 0H60V80H45Q47 40 42 0Z" fill={INK} opacity="0.09" />
          {finish === "gloss" && <path d="M15.5 12Q13.5 40 14 66L18 67Q17 40 19 12Z M43.6 22Q45.2 44 44.8 62L46.8 62Q47 44 45.4 22Z" fill="var(--pw-white)" opacity="0.6" />}
          <path d={spark(18, 29, 3)} fill="var(--pw-pink)" />
          <path d={spark(43, 28, 2.4)} fill={INK} />
          <g transform="rotate(-3 30 50)"><rect x="4" y="46" width="52" height="7.5" fill="var(--pw-pink)" stroke={INK} strokeWidth="1.2" /></g>
          <path d="M20 58.5H40" stroke={INK} strokeWidth="1.8" />
          <text x="30" y="41" textAnchor="middle" fontSize={Math.min(11.6, 58 / Math.max(1, brand.length))} fontWeight="900" fill="var(--pw-white)" stroke={INK} strokeWidth="2.4"
            strokeLinejoin="round" style={{ fontFamily: "var(--font-display)", paintOrder: "stroke" }}>{brand}</text>
          {/* plain white bottom gusset */}
          <path d="M0 64Q30 71.5 60 64V80H0Z" fill="var(--pw-white)" />
          <path d="M0 64Q30 71.5 60 64" stroke={INK} strokeWidth="1.2" fill="none" />
          {/* heat-sealed top edge */}
          <rect y="4" width="60" height="7" fill="var(--pw-yellow)" />
          <path d={SEAM} stroke={INK} strokeWidth="0.6" opacity="0.45" />
          <path d="M8 11H52" stroke={INK} strokeWidth="1.1" />
          {zipper && <>
            <path d="M11 17.2H49M11 19.8H49" stroke={INK} strokeWidth="1" />
            <rect x="42.5" y="15.7" width="4.6" height="5.6" rx="1" fill="var(--pw-blue)" stroke={INK} strokeWidth="1" />
          </>}
        </g>
        <path d={BODY} fill="none" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
