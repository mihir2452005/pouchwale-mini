import Image from "next/image";

/**
 * The Pouchwale Mini logo: the official PouchWale wordmark (never re-typeset) with a yellow "MINI" stamp beside it.
 *  - default: pink wordmark, for white and yellow surfaces
 *  - onColor: white wordmark, for pink, blue, orange and ink surfaces
 * Size it by height through className (the wordmark); `tag` sizes the stamp.
 * `alt` is empty by default because the logo usually sits inside a link that already names itself.
 */
export default function Logo({ onColor = false, className = "h-11", tag = "text-[11px] px-2 py-[3px]", alt = "", preload = false }: {
  onColor?: boolean; className?: string; tag?: string; alt?: string; preload?: boolean;
}) {
  return (
    <span className="inline-flex items-end gap-1.5">
      <Image
        src={onColor ? "/brand/logo-white.png" : "/brand/logo-pink.png"}
        width={1024} height={onColor ? 433 : 434}
        alt={alt} preload={preload}
        className={`block w-auto select-none ${className}`}
        draggable={false}
      />
      <span aria-hidden className={`mb-[2px] -rotate-6 rounded-full border-2 border-ink bg-yellow font-extrabold uppercase leading-none tracking-[0.06em] text-ink shadow-[2px_2px_0_0_var(--pw-ink)] ${tag}`}>
        Mini
      </span>
    </span>
  );
}
