"use client";

import dynamic from "next/dynamic";
import type { PouchViewerProps } from "./PouchViewer";

const Viewer = dynamic(() => import("./PouchViewer"), { ssr: false });

/**
 * Client-only, lazily loaded interactive viewer, so three.js never runs on the server or blocks first paint.
 * The sized box is rendered straight away, so the page does not jump when the 3D code arrives.
 */
export default function PouchView({ className = "", ...props }: PouchViewerProps) {
  return <div className={className}><Viewer {...props} className="h-full w-full" /></div>;
}
