"use client";

import Image from "next/image";
import { useContent } from "@/content/SiteProvider";

/**
 * The Pouchwale Mini logo: the official PouchWale wordmark (never re-typeset) with a yellow "MINI" stamp beside it.
 *  - default: pink wordmark, for white and yellow surfaces
 *  - onColor: white wordmark, for pink, blue, orange and ink surfaces
 * Size it by height through className (the wordmark); `tag` sizes the stamp, `pull` tucks it in beside "WALE"
 * (the second line of the wordmark ends at ~79% of its width, so the stamp sits in the space under the H).
 * `alt` is empty by default because the logo usually sits inside a link that already names itself.
 * An uploaded logo (Admin → Website content → Logo) replaces the built-in file; the stamp text is editable there too.
 */
export default function Logo({ onColor = false, className = "h-11", tag = "text-[14px] px-2.5 py-[4px]", pull = "-ml-4", alt = "", preload = false }: {
  onColor?: boolean; className?: string; tag?: string; pull?: string; alt?: string; preload?: boolean;
}) {
  const { brand } = useContent();
  const uploaded = onColor ? brand.logoOnColor : brand.logo;
  return (
    <span className="inline-flex items-end">
      {uploaded ? (
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded logo of any size and type, served from the database
        <img src={`/api/v1/media/${uploaded}`} alt={alt} className={`block w-auto select-none ${className}`} draggable={false} />
      ) : (
        <Image
          src={onColor ? "/brand/logo-white.png" : "/brand/logo-pink.png"}
          width={1024} height={onColor ? 433 : 434}
          alt={alt} preload={preload}
          className={`block w-auto select-none ${className}`}
          draggable={false}
        />
      )}
      {brand.tag && (
        <span aria-hidden className={`relative mb-[1px] -rotate-6 ${pull} rounded-full border-2 border-ink bg-yellow font-extrabold uppercase leading-none tracking-[0.06em] text-ink shadow-[2px_2px_0_0_var(--pw-ink)] ${tag}`}>
          {brand.tag}
        </span>
      )}
    </span>
  );
}
