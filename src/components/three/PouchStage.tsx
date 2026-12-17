"use client";

import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";
import { getActorsKey, subscribe } from "./stage";

const StageCanvas = dynamic(() => import("./StageCanvas"), { ssr: false });

/**
 * Site-wide stage for marketing pouches. three.js is only downloaded once a page actually places a pouch,
 * and the canvas then stays mounted across navigation so the WebGL context is created once.
 */
export default function PouchStage() {
  const key = useSyncExternalStore(subscribe, getActorsKey, () => "");
  const [mounted, setMounted] = useState(false);
  if (key && !mounted) setMounted(true);
  return mounted ? <StageCanvas /> : null;
}
