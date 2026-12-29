import type { FinishId, SizeId } from "@/lib/catalog";

/**
 * Registry behind the shared pouch stage.
 *
 * A page marks the places a pouch should sit with <PouchAnchor>. One fixed canvas (PouchStage) draws
 * every pouch on the page, so a page needs a single WebGL context however many pouches it shows.
 * Anchors that share an `actor` name are stops for the same pouch: it travels from one to the next on scroll.
 */
export type AnchorSpec = {
  actor: string;
  zipper: boolean;
  finish: FinishId;
  size: SizeId;
  /** share of the anchor box the pouch fills, 0..1 */
  fit: number;
  /** resting turn, radians */
  rotY: number;
  /** extra turn while the anchor crosses the viewport, radians */
  turn: number;
  /** keep the base on a shared floor line when sizes differ, so pouches can be compared side by side */
  grounded: boolean;
};
export type Anchor = { el: HTMLElement; spec: AnchorSpec; rect: DOMRect | null };

const anchors: Anchor[] = [];
const listeners = new Set<() => void>();
let actorsKey = "";

const byDomOrder = (a: Anchor, b: Anchor) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

function changed() {
  anchors.sort(byDomOrder);
  const key = [...new Set(anchors.map(a => a.spec.actor))].join("|");
  if (key === actorsKey) return;
  actorsKey = key;
  listeners.forEach(l => l());
}

export function addAnchor(a: Anchor) {
  anchors.push(a);
  changed();
  return () => {
    anchors.splice(anchors.indexOf(a), 1);
    changed();
  };
}

export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** "lead|standup": the pouches the current page needs */
export const getActorsKey = () => actorsKey;
export const anchorsOf = (actor: string) => anchors.filter(a => a.spec.actor === actor);
/** the box the stage canvas lives in: the first anchor on the page */
export const hostOf = () => anchors[0]?.el ?? null;

/** whether the 3D pouch is on screen; until then its anchor shows a still picture of it */
let drawn = false;
export const getDrawn = () => drawn;
export function setDrawn(next: boolean) {
  if (drawn === next) return;
  drawn = next;
  listeners.forEach(l => l());
}

/** Read every anchor's box once per frame. Returns whether any of them is on screen. */
export function measure() {
  let visible = false;
  const vh = window.innerHeight, vw = window.innerWidth;
  for (const a of anchors) {
    const r = (a.rect = a.el.getBoundingClientRect());
    if (r.bottom > -vh * 0.25 && r.top < vh * 1.25 && r.right > 0 && r.left < vw) visible = true;
  }
  return visible;
}

/** pointer position over the viewport, -1..1, for the pouches' lean towards the cursor */
export const pointer = { x: 0, y: 0 };
