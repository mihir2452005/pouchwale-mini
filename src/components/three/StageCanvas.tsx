"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import gsap from "gsap";
import * as THREE from "three";
import type { FinishId, SizeId } from "@/lib/catalog";
import PouchModel from "./PouchModel";
import Studio from "./Studio";
import { POUCH_H, POUCH_W } from "./pouchGeometry";
import { watchContext } from "./webgl";
import { anchorsOf, getActorsKey, hostOf, measure, pointer, setDrawn, subscribe } from "./stage";

const FOV = 22, CAM_Z = 16;
const WORLD_PER_VH = 2 * Math.tan((FOV * Math.PI) / 360) * CAM_Z; // world units covered by the viewport height at z = 0

/**
 * Renders only when asked. The frame is requested from the GSAP ticker (which also drives smooth scrolling)
 * and runs as a microtask, i.e. after the scroll position for this frame is final. That keeps each pouch
 * locked to its anchor instead of trailing the page by a frame.
 */
function Driver() {
  const advance = useThree(s => s.advance);
  useEffect(() => {
    let queued = false, wasVisible = true;
    const tick = (time: number) => {
      if (queued || document.hidden) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        const visible = measure();
        if (visible || wasVisible) advance(time); // one extra frame after the last pouch leaves, to clear it
        wasVisible = visible;
      });
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [advance]);
  return null;
}

/** One pouch. It sits on its active anchor and flies to the next one when that scrolls into view. */
function Actor({ name, calm }: { name: string; calm: boolean }) {
  const group = useRef<THREE.Group>(null);
  // what the pouch is right now: it takes the product, finish and size of the anchor it sits on
  const [look, setLook] = useState<{ zipper: boolean; finish: FinishId; size: SizeId; grounded: boolean }>({ zipper: false, finish: "matte", size: "m", grounded: false });
  const s = useRef({
    el: null as HTMLElement | null, shown: false, ready: false,
    off: new THREE.Vector3(), rotOff: 0, scaleOff: 0, tiltX: 0, tiltY: 0,
  });

  useEffect(() => () => setDrawn(false), []);

  useFrame((state, delta) => {
    const g = group.current, st = s.current;
    if (!g) return;
    const dt = Math.min(Math.max(delta, 0), 0.05);
    const vw = state.size.width, vh = state.size.height;
    // anchor boxes are measured against the viewport; the canvas sits inside the page, so work relative to it
    const c = state.gl.domElement.getBoundingClientRect();

    // the furthest anchor down the page that has properly entered the viewport wins
    const list = anchorsOf(name).filter(a => a.rect);
    let active = list[0];
    for (const a of list) if (a.rect!.top - c.top < vh * 0.78) active = a;
    if (!active) { g.visible = false; return; }
    const { spec } = active, r = active.rect!;
    if (spec.finish !== look.finish || spec.zipper !== look.zipper || spec.size !== look.size || spec.grounded !== look.grounded) setLook({ zipper: spec.zipper, finish: spec.finish, size: spec.size, grounded: spec.grounded });

    // until the print is ready the anchor's still picture stands in for the pouch
    if (st.ready) setDrawn(true); // the frame before this one drew it
    st.ready = !!g.getObjectByProperty("isMesh", true)?.visible;
    if (!st.ready) return;

    const wpp = WORLD_PER_VH / vh;
    const cy = r.top - c.top + r.height / 2;
    const tx = (r.left - c.left + r.width / 2 - vw / 2) * wpp;
    const ty = -(cy - vh / 2) * wpp;
    const ts = Math.min((r.height * spec.fit * wpp) / POUCH_H, (r.width * spec.fit * wpp) / POUCH_W);
    const trot = spec.rotY + (0.5 - cy / vh) * spec.turn;

    if (active.el !== st.el) {
      // new stop: keep the pouch where it is on screen, then let the offset to the new anchor run out
      if (st.el && st.shown && !calm) {
        st.off.set(g.position.x - tx, g.position.y - ty, 0);
        st.scaleOff = g.scale.x - ts;
        st.rotOff = g.rotation.y - trot + Math.PI * 2 * Math.sign(tx - g.position.x || 1);
      }
      st.el = active.el;
    }
    if (!st.shown && !active.el.querySelector("img")) {
      // entrance: takes the still picture's place in the same pose and, once the picture is gone, makes one full turn
      st.shown = true;
      if (!calm) st.rotOff = spec.rotY < 0 ? Math.PI * 2 : -Math.PI * 2;
    }

    const decay = Math.exp(-dt * 3.4);
    st.off.multiplyScalar(decay); st.rotOff *= decay; st.scaleOff *= decay;
    const lean = calm ? 1 : 1 - Math.exp(-dt * 4);
    st.tiltY += (pointer.x * 0.22 - st.tiltY) * lean;
    st.tiltX += (pointer.y * 0.1 - st.tiltX) * lean;

    const flight = st.off.length();
    const bob = calm ? 0 : Math.sin(state.clock.elapsedTime * 1.1 + tx) * 0.05 * ts;
    g.visible = true;
    g.position.set(tx + st.off.x, ty + st.off.y + bob, Math.min(2.5, flight * 0.35)); // lifts towards the camera mid-flight
    g.rotation.set(0.06 + (calm ? 0 : st.tiltX), trot + st.rotOff + (calm ? 0 : st.tiltY), 0);
    g.scale.setScalar(Math.max(0.0001, ts + st.scaleOff));
  });

  return <group ref={group} visible={false}><PouchModel {...look} /></group>;
}

function Actors({ calm }: { calm: boolean }) {
  const key = useSyncExternalStore(subscribe, getActorsKey, () => "");
  return key.split("|").filter(Boolean).map(name => <Actor key={name} name={name} calm={calm} />);
}

export default function StageCanvas() {
  const [calm] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    if (calm || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const move = (e: PointerEvent) => {
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = (e.clientY / innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [calm]);

  // The canvas lives inside the first anchor's box and scrolls with the page natively. A viewport-fixed
  // canvas that follows the page from script trails native touch scrolling by a frame and judders on phones.
  const host = useSyncExternalStore(subscribe, hostOf, () => null);
  if (!host) return null;

  return createPortal(
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <Canvas flat frameloop="never" dpr={[1, 1.5]} gl={{ antialias: true, alpha: true }} camera={{ fov: FOV, position: [0, 0, CAM_Z], near: 1, far: 60 }}
        onCreated={s => watchContext(s.gl.domElement)}
        style={{ pointerEvents: "none" }}>
        <Studio mirror />
        <Actors calm={calm} />
        <Driver />
      </Canvas>
    </div>,
    host,
  );
}
