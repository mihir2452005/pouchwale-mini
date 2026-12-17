"use client";

import Image from "next/image";
import { useContent } from "@/content/SiteProvider";

/**
 * The official PouchWale wordmark (never re-typeset).
 *  - default: for white and yellow surfaces
 *  - onColor: for pink, blue and orange surfaces
 * Admins can replace either file in Admin → Website content → Logo; otherwise the built-in files are used.
 * Size it by height through className; the width follows the file's own proportions.
 * `alt` is empty by default because the logo usually sits inside a link that already names itself.
 */
export default function Logo({ onColor = false, className = "h-11", alt = "", preload = false }: {
  onColor?: boolean; className?: string; alt?: string; preload?: boolean;
}) {
  const { brand } = useContent();
  const uploaded = onColor ? brand.logoOnColor : brand.logo;
  if (uploaded) {
    // eslint-disable-next-line @next/next/no-img-element -- uploaded file of unknown size, served from our own API
    return <img src={`/api/v1/media/${uploaded}`} alt={alt} className={`block w-auto select-none ${className}`} draggable={false}
      fetchPriority={preload ? "high" : undefined} />;
  }
  return (
    <Image
      src={onColor ? "/brand/logo-white.png" : "/brand/logo-pink.png"}
      width={1024} height={onColor ? 433 : 434}
      alt={alt} preload={preload}
      className={`block w-auto select-none ${className}`}
      draggable={false}
    />
  );
}
