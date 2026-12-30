"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { PouchViewerProps } from "./PouchViewer";
import { useCalm } from "./calm";

const load = () => import("./PouchViewer");
const Viewer = dynamic(load, { ssr: false });

/**
 * Client-only, lazily loaded interactive viewer, so three.js never runs on the server or blocks first paint.
 * Its code is fetched once the page is quiet; the 3D itself starts when the box is less than a screen away.
 * The sized box is rendered straight away, so the page does not jump when the 3D code arrives.
 */
export default function PouchView({ className = "", ...props }: PouchViewerProps) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const calm = useCalm(!near);
  useEffect(() => { if (calm) load().catch(() => {}); }, [calm]); // a failed fetch is tried again when it is needed
  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: "80% 0px" });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  return <div ref={box} className={className}>{near && <Viewer {...props} className="h-full w-full" />}</div>;
}
