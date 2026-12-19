"use client";

import { useSyncExternalStore } from "react";
import { useContent } from "@/content/SiteProvider";

let cache: boolean | undefined;
function detect() {
  if (cache === undefined) {
    try {
      const c = document.createElement("canvas");
      cache = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch { cache = false; }
  }
  return cache;
}
const never = () => () => {};

/** null on the server and during hydration, then whether this device can draw 3D */
export const useWebGL = () => useSyncExternalStore<boolean | null>(never, detect, () => null);

/** Shown in place of the 3D pouch on devices that cannot run WebGL. */
export function Pouch2D({ className = "" }: { className?: string }) {
  const { pouch3d } = useContent();
  return (
    <div className={`grid place-items-center ${className}`}>
      <div className="grid aspect-[2/3] h-3/5 place-items-center border-2 border-ink bg-yellow p-4 text-center text-[12px] font-bold uppercase shadow-pw-lg">
        {pouch3d.no3dTitle}<br />{pouch3d.no3dBody}
      </div>
    </div>
  );
}
