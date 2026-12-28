"use client";

import { useEffect, useRef } from "react";
import type { FinishId, SizeId } from "@/lib/catalog";
import { addAnchor } from "./stage";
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
  hidden?: boolean;
  grounded?: boolean;
  label?: string;
  className?: string;
};

/** A box on the page where the shared stage draws a 3D pouch. Size it with className. */
export default function PouchAnchor({
  actor, zipper = false, finish = "matte", size = "m", fit = 0.86, rotY = 0, turn = 0.5, hidden = false, grounded = false,
  label = "Illustrative 3D preview of a pouch", className = "",
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const webgl = useWebGL();

  useEffect(() => {
    if (!ref.current || !webgl) return;
    return addAnchor({ el: ref.current, rect: null, spec: { actor, zipper, finish, size, fit, rotY, turn, hidden, grounded } });
  }, [webgl, actor, zipper, finish, size, fit, rotY, turn, hidden, grounded]);

  if (webgl === false) return <PouchPicture label={label} fit={fit} hidden={hidden} className={className} />;
  return <div ref={ref} role="img" aria-label={label} className={className} />;
}
