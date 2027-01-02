"use client";

import Image from "next/image";
import { useContent } from "@/content/SiteProvider";

/**
 * The Pouchwale Mini logo: the official PouchWale wordmark (never re-typeset) with the yellow "MINI" stamp, gently
 * tilted, beside "WALE" and just over the foot of the H.
 *  - default: pink wordmark, for white and yellow surfaces
 *  - onColor: white wordmark, for pink, blue, orange and ink surfaces
 * Wordmark and stamp are one file (public/brand/logo-full-*.svg, traced from the official PNG), so they always appear
 * together. Only an uploaded logo or another stamp text in Admin is still put together from two parts.
 * Size it by height through className (the wordmark); the stamp scales with it and the whole logo is 3 times as wide.
 * `alt` is empty by default because the logo usually sits inside a link that already names itself.
 * An uploaded logo (Admin → Website content → Logo) replaces the built-in file; the stamp text is editable there too.
 * The same stamp is drawn in the order PDF (src/server/order-pdf.ts) and in public/brand/logo-mini*.png.
 */
export default function Logo({ onColor = false, className = "h-11", alt = "", preload = false }: {
  onColor?: boolean; className?: string; alt?: string; preload?: boolean;
}) {
  const { brand } = useContent();
  const uploaded = onColor ? brand.logoOnColor : brand.logo;
  const tag = brand.tag.trim();
  if (!uploaded && tag.toUpperCase() === "MINI") {
    return (
      <span className={`inline-flex ${className}`}>
        <Image src={onColor ? "/brand/logo-full-white.svg" : "/brand/logo-full-pink.svg"} width={387} height={130} alt={alt} preload={preload} unoptimized
          className="block h-full w-auto max-w-none select-none" draggable={false} />
      </span>
    );
  }
  return (
    <span className={`inline-flex ${className}`}>
      {uploaded ? (
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded logo of any size and type, served from the database
        <img src={`/api/v1/media/${uploaded}`} alt={alt} className="block h-full w-auto max-w-none select-none" draggable={false} />
      ) : (
        <Image
          src={onColor ? "/brand/logo-white.png" : "/brand/logo-pink.png"}
          width={1024} height={onColor ? 433 : 434}
          alt={alt} preload={preload}
          className="block h-full w-auto max-w-none select-none"
          draggable={false}
        />
      )}
      {tag && (
        // 130 units = the wordmark's height; 0 is its right edge, so the stamp starts to the left of this box
        <svg viewBox="0 0 80 130" className="block h-full w-auto shrink-0 select-none overflow-visible" aria-hidden>
          <g transform="translate(-2 82) rotate(-20) scale(0.85)">
            <rect x={-81.8} y={-26.6} width={175.4} height={65} rx={32.5} className="fill-ink" />
            <rect x={-85.8} y={-30.6} width={171.6} height={61.2} rx={30.6} strokeWidth={3.8} className="fill-yellow stroke-ink" />
            {/* a longer stamp text gets smaller letters, so it stays inside */}
            <text x={1.2} y={15.5} textAnchor="middle" fontSize={Math.min(39.7, 165 / tag.length)} letterSpacing="0.06em" strokeWidth={1} className="fill-ink stroke-ink font-extrabold">
              {tag.toUpperCase()}
            </text>
          </g>
        </svg>
      )}
    </span>
  );
}
