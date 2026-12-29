import { AREAS, DEVICES, PAGE_ID, movableLabel, ownOffset, selectorOf, siteCss, type Adjust, type Device, type LayoutMap, type Theme } from "@/content/layout";
import { gsap } from "@/animations/gsap";
import { EDITOR_PATH, type FromShop, type Look, type ToShop } from "./protocol";

/**
 * The shop's side of Admin → Visual editor. It runs only in an admin's preview, and only when the page is shown
 * inside the editor's frame on this same site. Any part of the page can be picked: a click picks the main part
 * under the pointer (the editor can step to a bigger or smaller part); drag it to move it, pull the corner handle to
 * resize, the top handle to turn; double-click any words to retype them. In "use the shop" mode the page works as
 * normal, so the cart, checkout and other screens can be opened and then edited.
 * Every change goes to the editor page, which keeps the one true copy and sends the new state back.
 */

const UI_CSS = `
.pw-visual [aria-label="Preview"]{display:none!important}
.pw-visual.pw-edit, .pw-visual.pw-edit *{user-select:none;-webkit-user-select:none}
.pw-visual.pw-edit *{cursor:default}
.pw-visual.pw-edit .pw-hover{outline:2px dashed #149EDA!important;outline-offset:3px;cursor:grab}
#pw-handles{position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #FE4587;box-shadow:0 0 0 1px #fff;display:none}
#pw-handles .pw-h{position:absolute;width:16px;height:16px;border:2px solid #111;background:#fff;border-radius:50%;pointer-events:auto;touch-action:none}
#pw-handles .pw-h-size{right:-9px;bottom:-9px;cursor:nwse-resize;background:#F3E33F;border-radius:4px}
#pw-handles .pw-h-turn{left:50%;top:-34px;margin-left:-8px;cursor:grab;background:#149EDA}
#pw-handles .pw-stem{position:absolute;left:50%;top:-20px;width:2px;height:18px;background:#FE4587}
#pw-handles .pw-name{position:absolute;left:-2px;top:-30px;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#FE4587;color:#fff;font:800 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:6px 6px 6px 0;text-transform:uppercase;letter-spacing:.04em}
#pw-typing{position:fixed;z-index:2147483647;min-width:180px;max-width:min(640px,90vw);padding:8px 10px;border:3px solid #F3E33F;border-radius:10px;background:#fff;color:#111;font:600 15px/1.4 system-ui,sans-serif;box-shadow:4px 4px 0 #111;resize:both;user-select:text;-webkit-user-select:text;cursor:text}
`;

/** Kinds of things a plain click picks, when the pointer is not on one of the shop's main parts. */
const MEANINGFUL = new Set(["a", "button", "input", "textarea", "select", "label", "img", "svg", "canvas", "p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "span", "strong", "em", "small", "table", "tr", "td", "th", "dt", "dd"]);
/** The page areas each content section's words are shown in, to choose well when the same words are used twice. */
const HINTS: [string, string[]][] = [
  ["#intro", ["hero"]], ["hero.", ["hero"]], ["#sample-kit", ["sampleKit", "forms"]], ["sampleKit.", ["sampleKit", "forms"]],
  ["#order", ["order", "designer", "products"]], ["order.", ["order", "designer", "products"]], ["#checkout", ["checkout", "forms", "products"]],
  ["header.", ["nav", "brand"]], ["#site-menu", ["nav"]], ["footer.", ["brand", "faq", "footer"]], ["cart.", ["cart", "products"]],
  ["legal.", ["legal"]], ["account.", ["account", "tracking", "artwork", "forms", "products"]],
];

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const deviceNow = (): Device => (matchMedia(DEVICES.d.media).matches ? "d" : "m");
const ours = (el: Element) => !!el.closest("#pw-handles, #pw-typing");

/** The name the editor uses for an element: its data-move mark, or a path from the nearest mark or page id. */
function idOf(el: Element): string | null {
  const steps: string[] = [];
  for (let cur: Element | null = el; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
    if (ours(cur)) return null;
    const mark = (cur as HTMLElement).dataset?.move;
    if (mark) return [mark, ...steps].join("/");
    if (cur.id && PAGE_ID.test(cur.id) && !cur.id.startsWith("pw-")) return [`#${cur.id}`, ...steps].join("/");
    const tag = cur.localName;
    if (!/^[a-z][a-z0-9]{0,9}$/.test(tag) || steps.length >= 14) return null;
    let n = 1;
    for (let s = cur.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === tag) n++;
    if (n > 999) return null;
    steps.unshift(`${tag}:${n}`);
  }
  return null;
}
const parts = (id: string) => { try { return Array.from(document.querySelectorAll<HTMLElement>(selectorOf(id))); } catch { return []; } };
/** The visible copy of a part (some parts exist twice, one for phones and one for computers). */
const shown = (id: string) => parts(id).find(el => el.getClientRects().length > 0) ?? null;

/** What to call a part in the editor: its label, and for a part without one, the start of its words. */
function nameOf(el: Element, id: string) {
  const label = movableLabel(id);
  if (!id.includes("/")) return label;
  const words = norm(el.textContent ?? "") || (el as HTMLInputElement).placeholder || el.getAttribute("aria-label") || "";
  return words ? `${label} “${words.length > 28 ? `${words.slice(0, 27)}…` : words}”` : label;
}

/** Starts the editing helper; returns the function that stops it. Loaded only inside the editor frame (VisualEditGate). */
export function startVisualAgent({ fill }: { fill: (text: string) => string }): (() => void) | undefined {
  let parentWin: Window;
  try {
    if (window.parent === window || !window.parent.location.pathname.startsWith(EDITOR_PATH)) return;
    parentWin = window.parent;
  } catch { return; } // a frame on another site: never switch on

  const send = (m: FromShop) => parentWin.postMessage(m, location.origin);
  let theme: Partial<Theme> = {};
  let layout: LayoutMap = {};
  let selected: string | null = null;
  let chain: { id: string; el: HTMLElement }[] = [];
  let level = 0;
  let texts: Record<string, string> = {};
  let device = deviceNow();
  let mode: "edit" | "use" = "edit";

  const root = document.documentElement;
  root.classList.add("pw-visual", "pw-edit");
  const ui = document.createElement("style");
  ui.id = "pw-visual-ui";
  ui.textContent = UI_CSS;
  document.head.append(ui);
  const box = document.createElement("div");
  box.id = "pw-handles";
  box.innerHTML = `<span class="pw-name"></span><span class="pw-stem"></span><span class="pw-h pw-h-turn" title="Drag to turn"></span><span class="pw-h pw-h-size" title="Drag to resize"></span>`;
  document.body.append(box);
  const nameTag = box.querySelector<HTMLElement>(".pw-name")!;

  const adj = (id: string): Adjust => layout[id]?.[device] ?? {};
  const restyle = () => {
    const tag = document.getElementById("pw-site-style");
    if (tag) tag.textContent = siteCss(theme, layout, { editing: true });
  };
  // entrance animations: jump to their end, then drop what they leave on changed parts, so what you see is the saved layout
  const settle = () => {
    gsap.globalTimeline.getChildren(true, true, true).forEach(t => { if (t.repeat() !== -1 && t.progress() < 1) t.progress(1); });
    document.querySelectorAll<HTMLElement>("[data-move]").forEach(el => {
      for (const p of ["transform", "translate", "scale", "rotate", "opacity", "visibility"]) el.style.removeProperty(p);
    });
    // any other changed part: only where the animation library left its marks (it sets translate: none)
    for (const id of Object.keys(layout)) for (const el of parts(id)) {
      if (el.style.translate === "none" || el.style.scale === "none" || el.style.rotate === "none")
        for (const p of ["transform", "translate", "scale", "rotate"]) el.style.removeProperty(p);
    }
  };
  const setLocal = (id: string, patch: Adjust) => {
    layout = { ...layout, [id]: { ...layout[id], [device]: { ...adj(id), ...patch } } };
    restyle();
  };
  /** A move keeps the part's own offset (a part centred by its classes stays centred). */
  const withOwnOffset = (id: string, el: HTMLElement | null, patch: Adjust): Adjust => {
    const a = adj(id);
    if (a.t || a.x || a.y || !el) return patch;
    const t = ownOffset(getComputedStyle(el).translate);
    return t ? { ...patch, t } : patch;
  };

  // ---------- words: find which saved words are shown where ----------
  type Matcher = { key: string; shown: string; exact: boolean; re?: RegExp };
  let matchers: Matcher[] = [];
  const buildMatchers = () => {
    matchers = [];
    for (const [key, raw] of Object.entries(texts)) {
      const shownText = norm(fill(raw));
      if (!shownText) continue;
      if (!/\{\w+\}/.test(shownText)) { matchers.push({ key, shown: shownText, exact: true }); continue; }
      // words with values filled in on the page ({price}, {n}…): match any value in their place
      if (norm(shownText.replace(/\{\w+\}/g, "")).length < 3) continue;
      matchers.push({ key, shown: shownText, exact: false, re: new RegExp(`^${shownText.split(/\{\w+\}/).map(esc).join(".+?")}$`, "s") });
    }
  };
  const keysFor = (raw: string | null | undefined) => {
    const t = norm(raw ?? "");
    if (!t || t.length > 6000) return [];
    return matchers.filter(m => (m.exact ? m.shown === t : m.re!.test(t))).map(m => m.key);
  };
  const hintsOf = (el: Element) => {
    const out = new Set<string>();
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const mark = (cur as HTMLElement).dataset?.move ?? (cur.id ? `#${cur.id}` : "");
      for (const [start, sections] of HINTS) if (mark && mark.startsWith(start)) sections.forEach(s => out.add(s));
    }
    return out;
  };
  const rank = (keys: string[], el: Element) => {
    const hints = hintsOf(el);
    return [...keys].sort((a, b) => Number(!hints.has(a.split(".")[0])) - Number(!hints.has(b.split(".")[0])));
  };
  const textNodeAt = (x: number, y: number): Text | null => {
    const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
    const node = d.caretPositionFromPoint?.(x, y)?.offsetNode ?? d.caretRangeFromPoint?.(x, y)?.startContainer ?? null;
    return node && node.nodeType === Node.TEXT_NODE && norm(node.nodeValue ?? "") ? (node as Text) : null;
  };
  /** The saved words shown at a point: the smallest piece of the page whose words are exactly one saved text. */
  const wordsAt = (target: Element, x: number, y: number): { keys: string[]; at: Element } | null => {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const keys = [...keysFor(target.placeholder), ...keysFor(target.type === "submit" || target.type === "button" ? target.value : "")];
      if (keys.length) return { keys: rank(keys, target), at: target };
    }
    const node = textNodeAt(x, y);
    const levels: (Node | null)[] = node && target.contains(node) ? [node, node.parentElement] : [target];
    while (levels.length < 6) levels.push((levels[levels.length - 1] as Element | null)?.parentElement ?? null);
    for (const lv of levels) {
      if (!lv || (lv instanceof Element && (ours(lv) || lv === document.body))) break;
      const keys = keysFor(lv.nodeType === Node.TEXT_NODE ? lv.nodeValue : (lv as Element).textContent);
      if (keys.length) { const at = lv instanceof Element ? lv : lv.parentElement!; return { keys: rank(keys, at), at }; }
      // aria-only words (icon buttons and the like)
      if (lv instanceof Element && lv.getAttribute("aria-label")) {
        const k = keysFor(lv.getAttribute("aria-label"));
        if (k.length && !norm(lv.textContent ?? "")) return { keys: rank(k, lv), at: lv };
      }
    }
    return null;
  };
  /** Shows new words in the page straight away (words with values filled in on the page update after saving). */
  const showText = (key: string, before: string, value: string) => {
    const was = norm(fill(before)), now = fill(value);
    if (!was || /\{\w+\}/.test(was)) return;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (norm(n.nodeValue ?? "") !== was || (n.parentElement && ours(n.parentElement))) continue;
      const v = n.nodeValue ?? "";
      n.nodeValue = `${v.match(/^\s*/)![0]}${now}${v.match(/\s*$/)![0]}`;
    }
    document.querySelectorAll<HTMLInputElement>("input[placeholder], textarea[placeholder]").forEach(el => { if (norm(el.placeholder) === was) el.placeholder = now; });
    void key;
  };

  // ---------- picking ----------
  const lookOf = (el: HTMLElement): Look => {
    const cs = getComputedStyle(el);
    return { f: Math.round(parseFloat(cs.fontSize) * 10) / 10, w: Number(cs.fontWeight) || 400, k: Math.round(parseFloat(cs.borderTopLeftRadius) || 0), o: Number(cs.opacity) };
  };
  /** The parts under a point, smallest first, and which one a plain click picks. */
  const chainAt = (target: Element | null): { chain: { id: string; el: HTMLElement }[]; level: number } => {
    const out: { id: string; el: HTMLElement }[] = [];
    for (let cur = target; cur && cur !== document.body; cur = cur.parentElement) {
      if (!(cur instanceof HTMLElement || cur instanceof SVGElement) || ours(cur)) continue;
      if (cur.getClientRects().length === 0) continue;
      const id = idOf(cur);
      if (id && !out.some(c => c.id === id)) out.push({ id, el: cur as HTMLElement });
    }
    const named = out.findIndex(c => !c.id.includes("/") && !c.id.startsWith("#") && !AREAS.has(c.id));
    const meaningful = out.findIndex(c => MEANINGFUL.has(c.el.localName));
    return { chain: out, level: named >= 0 ? named : Math.max(0, meaningful) };
  };
  const pickAt = (x: number, y: number, target: Element) => {
    // look through layers on top that are not parts of the page
    const t = idOf(target) ? target : document.elementsFromPoint(x, y).find(el => !ours(el) && idOf(el)) ?? null;
    return chainAt(t);
  };

  // the selection box follows the part as the page scrolls or animates
  let raf = 0;
  const track = () => {
    const el = mode === "edit" && selected ? (chain[level]?.id === selected && chain[level].el.isConnected ? chain[level].el : shown(selected)) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { display: "block", left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    } else box.style.display = "none";
    raf = requestAnimationFrame(track);
  };
  raf = requestAnimationFrame(track);

  let lastWords: string[] = [];
  const announce = (words: string[] = lastWords) => {
    lastWords = words;
    const c = chain[level];
    if (!c) { selected = null; nameTag.textContent = ""; send({ pw: "select", id: null, label: "", chain: [], level: 0, editKeys: [], look: null }); return; }
    selected = c.id;
    nameTag.textContent = nameOf(c.el, c.id);
    send({ pw: "select", id: c.id, label: nameOf(c.el, c.id), chain: chain.map(x => ({ id: x.id, label: nameOf(x.el, x.id) })), level, editKeys: words, look: lookOf(c.el) });
  };

  // gestures: move (the part), size (corner handle), turn (top handle)
  type Drag = { kind: "move" | "size" | "turn"; id: string; el: HTMLElement; x0: number; y0: number; start: Adjust; cx: number; cy: number; moved: boolean; pointer: number };
  let drag: Drag | null = null;

  const onDown = (e: PointerEvent) => {
    if (mode !== "edit" || e.button !== 0) return;
    const t = e.target as Element;
    if (ours(t) && !t.closest(".pw-h")) return; // the typing box
    closeTyping(true);
    e.preventDefault();
    e.stopPropagation();
    const handle = t.closest<HTMLElement>(".pw-h");
    let el: HTMLElement | null;
    if (handle) el = selected ? (chain[level]?.id === selected ? chain[level].el : shown(selected)) : null;
    else {
      const picked = pickAt(e.clientX, e.clientY, t);
      const next = picked.chain[picked.level];
      // a second click on what is already picked keeps the chosen size (bigger or smaller part)
      if (!next || !chain.some(c => c.id === selected && c.el.contains(t))) { chain = picked.chain; level = picked.level; }
      el = chain[level]?.el ?? null;
      const words = wordsAt(t, e.clientX, e.clientY);
      announce(words?.keys ?? []);
    }
    if (!el || !selected) return;
    settle();
    const r = el.getBoundingClientRect();
    drag = { kind: handle ? (handle.classList.contains("pw-h-size") ? "size" : "turn") : "move", id: selected, el, x0: e.clientX, y0: e.clientY,
      start: { ...adj(selected) }, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: false, pointer: e.pointerId };
    (handle ?? el).setPointerCapture?.(e.pointerId);
  };

  let hovered: Element | null = null;
  const onMove = (e: PointerEvent) => {
    if (mode !== "edit") return;
    if (!drag) {
      const t = e.target as Element;
      const c = ours(t) ? null : pickAt(e.clientX, e.clientY, t);
      const over = c ? c.chain[c.level]?.el ?? null : null;
      if (over !== hovered) { hovered?.classList.remove("pw-hover"); over?.classList.add("pw-hover"); hovered = over; }
      return;
    }
    if (e.pointerId !== drag.pointer) return;
    let dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) drag.start = { ...drag.start, ...withOwnOffset(drag.id, drag.el, {}) };
    drag.moved = true;
    const s = drag.start;
    if (drag.kind === "move") {
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // Shift: straight lines only
      setLocal(drag.id, { ...(s.t && { t: s.t }), x: Math.round((s.x ?? 0) + dx), y: Math.round((s.y ?? 0) + dy) });
    } else if (drag.kind === "size") {
      const d0 = Math.hypot(drag.x0 - drag.cx, drag.y0 - drag.cy) || 1;
      const d1 = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy);
      setLocal(drag.id, { s: Math.min(5, Math.max(0.1, Math.round((s.s ?? 1) * (d1 / d0) * 100) / 100)) });
    } else {
      const a0 = Math.atan2(drag.y0 - drag.cy, drag.x0 - drag.cx), a1 = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
      let r = (s.r ?? 0) + ((a1 - a0) * 180) / Math.PI;
      r = ((r + 540) % 360) - 180;
      setLocal(drag.id, { r: e.shiftKey ? Math.round(r / 15) * 15 : Math.round(r) }); // Shift: steps of 15°
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    const now = adj(d.id);
    const patch: Adjust = d.kind === "move" ? { ...(now.t && { t: now.t }), x: now.x ?? 0, y: now.y ?? 0 } : d.kind === "size" ? { s: now.s ?? 1 } : { r: now.r ?? 0 };
    send({ pw: "adjust", id: d.id, device, patch });
  };

  // in edit mode no link, button or form works: a click only picks
  const swallow = (e: Event) => {
    if (mode !== "edit" || ours(e.target as Element)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  // ---------- retyping words: a small box over the words ----------
  let typing: { el: HTMLTextAreaElement; key: string; before: string } | null = null;
  const closeTyping = (keep: boolean) => {
    const t = typing;
    if (!t) return;
    typing = null;
    t.el.remove();
    const value = t.el.value.replace(/\r/g, "");
    if (!keep || value === t.before) { showText(t.key, value, t.before); return; }
    send({ pw: "text", key: t.key, value });
  };
  const openTyping = (key: string, at: Element) => {
    closeTyping(true);
    const before = texts[key] ?? "";
    const el = document.createElement("textarea");
    el.id = "pw-typing";
    el.value = before;
    el.rows = Math.min(6, Math.max(1, Math.ceil(before.length / 48)));
    el.setAttribute("aria-label", "New words");
    const r = at.getBoundingClientRect();
    Object.assign(el.style, { left: `${Math.max(8, Math.min(r.left, innerWidth - 260))}px`, top: `${Math.max(8, Math.min(r.top - 6, innerHeight - 120))}px`, width: `${Math.max(220, Math.min(r.width + 24, 640))}px` });
    document.body.append(el);
    typing = { el, key, before };
    el.focus();
    el.select();
    let last = before;
    el.addEventListener("input", () => { showText(key, last, el.value); last = el.value; });
    el.addEventListener("keydown", k => {
      k.stopPropagation();
      if (k.key === "Enter" && !k.shiftKey) { k.preventDefault(); closeTyping(true); }
      if (k.key === "Escape") { k.preventDefault(); showText(key, last, before); last = before; el.value = before; closeTyping(false); }
    });
    el.addEventListener("blur", () => { if (typing?.el === el) closeTyping(true); });
  };
  const onDouble = (e: MouseEvent) => {
    if (mode !== "edit" || ours(e.target as Element)) return;
    e.preventDefault();
    const w = wordsAt(e.target as Element, e.clientX, e.clientY);
    if (w) openTyping(w.keys[0], w.at);
    else send({ pw: "noWords" });
  };

  const onKey = (e: KeyboardEvent) => {
    if (mode !== "edit" || typing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); send({ pw: e.shiftKey ? "redo" : "undo" }); return; }
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (move) {
      e.preventDefault();
      const a = adj(selected);
      const patch = withOwnOffset(selected, chain[level]?.el ?? shown(selected), { x: (a.x ?? 0) + move[0], y: (a.y ?? 0) + move[1] });
      setLocal(selected, patch);
      send({ pw: "adjust", id: selected, device, patch });
    }
    if (e.key === "Escape") { chain = []; level = 0; announce([]); }
  };

  const setMode = (m: "edit" | "use") => {
    mode = m;
    root.classList.toggle("pw-edit", m === "edit");
    if (m === "use") { closeTyping(true); hovered?.classList.remove("pw-hover"); hovered = null; }
  };

  const present = () => Object.keys(layout).filter(id => parts(id).length > 0);
  const onMessage = (e: MessageEvent<ToShop>) => {
    if (e.origin !== location.origin || e.source !== parentWin || !e.data || typeof e.data !== "object") return;
    const m = e.data;
    if (m.pw === "state") {
      theme = m.theme; layout = m.layout;
      if (m.selected !== selected) {
        selected = m.selected;
        const el = selected ? shown(selected) : null;
        if (el && selected) { const c = chainAt(el); chain = c.chain; level = Math.max(0, chain.findIndex(x => x.id === selected)); }
        else chain = [];
        nameTag.textContent = el && selected ? nameOf(el, selected) : "";
      }
      settle();
      restyle();
      send({ pw: "present", ids: present() });
    } else if (m.pw === "texts") { texts = m.texts; buildMatchers(); }
    else if (m.pw === "setText") {
      const before = texts[m.key] ?? "";
      texts = { ...texts, [m.key]: m.value };
      buildMatchers();
      showText(m.key, before, m.value);
    } else if (m.pw === "reveal") shown(m.id)?.scrollIntoView({ block: "center", behavior: "smooth" });
    else if (m.pw === "mode") setMode(m.mode);
    else if (m.pw === "level") {
      const next = Math.min(chain.length - 1, Math.max(0, m.level));
      if (chain[next]) { level = next; announce(); }
    }
  };

  const media = matchMedia(DEVICES.d.media);
  const onDevice = () => { device = deviceNow(); send({ pw: "device", device }); };

  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("pointermove", onMove, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onUp, true);
  document.addEventListener("click", swallow, true);
  document.addEventListener("submit", swallow, true);
  document.addEventListener("dblclick", onDouble, true);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("message", onMessage);
  media.addEventListener("change", onDevice);

  // wait for the entrance animations to finish, then tell the editor which main parts this page has
  const hello = setTimeout(() => {
    settle();
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-move]"));
    const names: Record<string, string> = {};
    for (const el of els) names[el.dataset.move!] = nameOf(el, el.dataset.move!);
    send({ pw: "ready", device, ids: Object.keys(names), names, path: location.pathname });
  }, 1400);

  return () => {
    clearTimeout(hello);
    cancelAnimationFrame(raf);
    closeTyping(false);
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerup", onUp, true);
    document.removeEventListener("pointercancel", onUp, true);
    document.removeEventListener("click", swallow, true);
    document.removeEventListener("submit", swallow, true);
    document.removeEventListener("dblclick", onDouble, true);
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("message", onMessage);
    media.removeEventListener("change", onDevice);
    root.classList.remove("pw-visual", "pw-edit");
    hovered?.classList.remove("pw-hover");
    ui.remove();
    box.remove();
  };
}
