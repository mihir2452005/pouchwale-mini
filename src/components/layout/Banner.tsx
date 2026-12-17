"use client";

import { useContent } from "@/content/SiteProvider";

/** The notice bar under the header (Admin → Website content → Site). Empty text hides it. */
export default function Banner() {
  const { banner } = useContent().site;
  if (!banner.trim()) return null;
  return (
    <p className="border-b-2 border-ink bg-yellow-tint px-4 py-1.5 text-center text-[12px] font-extrabold uppercase leading-4 tracking-[0.04em] text-ink">
      {banner}
    </p>
  );
}
