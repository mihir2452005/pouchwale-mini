import Image from "next/image";

/**
 * The official PouchWale wordmark (never re-typeset).
 *  - default: pink, for white and yellow surfaces
 *  - onColor: white, for pink, blue and orange surfaces
 * Size it by height through className; the width follows the file's own proportions.
 * `alt` is empty by default because the logo usually sits inside a link that already names itself.
 */
export default function Logo({ onColor = false, className = "h-11", alt = "", preload = false }: {
  onColor?: boolean; className?: string; alt?: string; preload?: boolean;
}) {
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
