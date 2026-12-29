"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { FinishId, SizeId } from "@/lib/catalog";
import { addAnchor, getDrawn, subscribe } from "./stage";
import { PouchPicture, useWebGL } from "./webgl";

type Props = {
  /** pouches with the same actor name are one pouch that travels between its anchors */
  actor: string;
  zipper?: boolean;
  finish?: FinishId;
  size?: SizeId;
  fit?: number;
  rotY?: number;
  turn?: number;
  grounded?: boolean;
  label?: string;
  className?: string;
};

/** A box on the page where the shared stage draws a 3D pouch. Size it with className. */
export default function PouchAnchor({
  actor, zipper = false, finish = "matte", size = "m", fit = 0.86, rotY = 0, turn = 0.5, grounded = false,
  label = "Illustrative 3D preview of a pouch", className = "",
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const webgl = useWebGL();
  const drawn = useSyncExternalStore(subscribe, getDrawn, () => false);

  useEffect(() => {
    if (!ref.current || !webgl) return;
    return addAnchor({ el: ref.current, rect: null, spec: { actor, zipper, finish, size, fit, rotY, turn, grounded } });
  }, [webgl, actor, zipper, finish, size, fit, rotY, turn, grounded]);

  if (webgl === false) return <PouchPicture label={label} fit={fit} className={className} />;
  return (
    <div ref={ref} role="img" aria-label={label} className={className}>
      {/* a still pouch until the 3D one is drawn; also in the page as it arrives, before any script has run */}
      {!drawn && <PouchPicture label="" fit={fit} className="absolute inset-0" />}
    </div>
  );
}
