import { DEVICES, movableLabel, siteCss, type Adjust, type Device, type LayoutMap, type Theme } from "@/content/layout";
import { gsap } from "@/animations/gsap";
import { EDITOR_PATH, type FromShop, type ToShop } from "./protocol";

/**
 * The shop's side of Admin → Visual editor. It runs only in an admin's preview, and only when the page is shown
 * inside the editor's frame on this same site. It lets the admin pick a part (anything marked data-move), drag it,
 * pull the corner handle to resize, the top handle to turn, and double-click words (data-edit) to retype them.
 * Every change goes to the editor page, which keeps the one true copy and sends the new state back.
 */

const UI_CSS = `
.pw-visual [aria-label="Preview"]{display:none!important}
.pw-visual, .pw-visual *{user-select:none;-webkit-user-select:none}
.pw-visual [data-move]{cursor:grab}
.pw-visual .pw-hover{outline:2px dashed #149EDA;outline-offset:3px}
.pw-visual [data-edit][contenteditable="plaintext-only"],.pw-visual [data-edit][contenteditable="true"]{outline:3px solid #F3E33F!important;outline-offset:3px;cursor:text;user-select:text;-webkit-user-select:text}
#pw-handles{position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #FE4587;box-shadow:0 0 0 1px #fff;display:none}
#pw-handles .pw-h{position:absolute;width:16px;height:16px;border:2px solid #111;background:#fff;border-radius:50%;pointer-events:auto;touch-action:none}
#pw-handles .pw-h-size{right:-9px;bottom:-9px;cursor:nwse-resize;background:#F3E33F;border-radius:4px}
#pw-handles .pw-h-turn{left:50%;top:-34px;margin-left:-8px;cursor:grab;background:#149EDA}
#pw-handles .pw-stem{position:absolute;left:50%;top:-20px;width:2px;height:18px;background:#FE4587}
#pw-handles .pw-name{position:absolute;left:-2px;top:-30px;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#FE4587;color:#fff;font:800 11px/1 system-ui,sans-serif;padding:5px 7px;border-radius:6px 6px 6px 0;text-transform:uppercase;letter-spacing:.04em}
`;

const deviceNow = (): Device => (matchMedia(DEVICES.d.media).matches ? "d" : "m");
const parts = (id: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-move="${CSS.escape(id)}"]`));
/** The visible copy of a part (some parts exist twice, one for phones and one for computers). */
const shown = (id: string) => parts(id).find(el => el.getClientRects().length > 0) ?? null;
/** The part under the pointer, looking through layers on top (the 3D pouch is drawn on a canvas above the page). */
const partAt = (e: { target: EventTarget | null; clientX: number; clientY: number }) =>
  (e.target as HTMLElement).closest?.<HTMLElement>("[data-move]") ??
  document.elementsFromPoint(e.clientX, e.clientY).map(el => el.closest<HTMLElement>("[data-move]")).find(Boolean) ?? null;

/** Starts the editing helper; returns the function that stops it. Loaded only inside the editor frame (VisualEditGate). */
export function startVisualAgent(): (() => void) | undefined {
  {
    let parentWin: Window;
    try {
      if (window.parent === window || !window.parent.location.pathname.startsWith(EDITOR_PATH)) return;
      parentWin = window.parent;
    } catch { return; } // a frame on another site: never switch on

    const send = (m: FromShop) => parentWin.postMessage(m, location.origin);
    let theme: Partial<Theme> = {};
    let layout: LayoutMap = {};
    let selected: string | null = null;
    let texts: Record<string, string> = {};
    let device = deviceNow();
    let editing: HTMLElement | null = null;

    const root = document.documentElement;
    root.classList.add("pw-visual");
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
    // entrance animations: jump to their end, then drop the transform they leave on parts, so what you see is exactly the saved layout
    const settle = () => {
      gsap.globalTimeline.getChildren(true, true, true).forEach(t => { if (t.repeat() !== -1 && t.progress() < 1) t.progress(1); });
      clearParts();
    };
    const clearParts = () => document.querySelectorAll<HTMLElement>("[data-move]").forEach(el => {
      for (const p of ["transform", "translate", "scale", "rotate", "opacity", "visibility"]) el.style.removeProperty(p);
    });
    const setLocal = (id: string, patch: Adjust) => {
      layout = { ...layout, [id]: { ...layout[id], [device]: { ...adj(id), ...patch } } };
      restyle();
    };

    // the selection box follows the part as the page scrolls or animates
    let raf = 0;
    const track = () => {
      const el = selected ? shown(selected) : null;
      if (el) {
        const r = el.getBoundingClientRect();
        Object.assign(box.style, { display: "block", left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      } else box.style.display = "none";
      raf = requestAnimationFrame(track);
    };
    raf = requestAnimationFrame(track);

    const select = (id: string | null, editKey: string | null = null) => {
      selected = id;
      nameTag.textContent = id ? movableLabel(id) : "";
      send({ pw: "select", id, editKey });
    };

    // gestures: move (the part), size (corner handle), turn (top handle)
    type Drag = { kind: "move" | "size" | "turn"; id: string; x0: number; y0: number; start: Adjust; cx: number; cy: number; moved: boolean; pointer: number };
    let drag: Drag | null = null;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (editing && editing.contains(t)) return; // clicking inside the words being typed
      if (editing) editing.blur();
      const handle = t.closest<HTMLElement>(".pw-h");
      const part = handle ? (selected ? shown(selected) : null) : partAt(e);
      e.preventDefault();
      e.stopPropagation();
      if (!part) { select(null); return; }
      const id = part.dataset.move!;
      if (!handle && id !== selected) select(id, t.closest<HTMLElement>("[data-edit]")?.dataset.edit ?? part.dataset.edit ?? null);
      settle();
      const r = part.getBoundingClientRect();
      drag = { kind: handle ? (handle.classList.contains("pw-h-size") ? "size" : "turn") : "move", id, x0: e.clientX, y0: e.clientY,
        start: { ...adj(id) }, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: false, pointer: e.pointerId };
      (handle ?? part).setPointerCapture?.(e.pointerId);
    };

    const onMove = (e: PointerEvent) => {
      // hover outline on the innermost part under the pointer
      if (!drag) {
        const over = partAt(e);
        document.querySelectorAll(".pw-hover").forEach(el => el !== over && el.classList.remove("pw-hover"));
        over?.classList.add("pw-hover");
        return;
      }
      if (e.pointerId !== drag.pointer) return;
      let dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      const s = drag.start;
      if (drag.kind === "move") {
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // Shift: straight lines only
        setLocal(drag.id, { x: Math.round((s.x ?? 0) + dx), y: Math.round((s.y ?? 0) + dy) });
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
      const patch: Adjust = d.kind === "move" ? { x: now.x ?? 0, y: now.y ?? 0 } : d.kind === "size" ? { s: now.s ?? 1 } : { r: now.r ?? 0 };
      send({ pw: "adjust", id: d.id, device, patch });
    };

    // no link, button or form works while editing: a click only picks
    const swallow = (e: Event) => {
      if (editing && editing.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const finishText = (el: HTMLElement, keep: boolean, before: string) => {
      el.removeAttribute("contenteditable");
      editing = null;
      const value = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (!keep) { el.textContent = before; return; }
      send({ pw: "text", key: el.dataset.edit!, value });
    };
    const onDouble = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-edit]");
      if (!el) return;
      e.preventDefault();
      const key = el.dataset.edit!;
      const shownText = el.textContent ?? "";
      // retype the words as saved, with {days} and the like, not as filled in
      if (texts[key] !== undefined) el.textContent = texts[key];
      el.setAttribute("contenteditable", "plaintext-only");
      if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
      editing = el;
      el.focus();
      getSelection()?.selectAllChildren(el);
      let done = false;
      const end = (keep: boolean) => { if (done) return; done = true; el.removeEventListener("keydown", keys); finishText(el, keep, shownText); };
      const keys = (k: KeyboardEvent) => {
        k.stopPropagation();
        if (k.key === "Enter") { k.preventDefault(); end(true); el.blur(); }
        if (k.key === "Escape") { k.preventDefault(); end(false); el.blur(); }
      };
      el.addEventListener("keydown", keys);
      el.addEventListener("blur", () => end(true), { once: true });
    };

    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); send({ pw: e.shiftKey ? "redo" : "undo" }); return; }
      if (!selected) return;
      const step = e.shiftKey ? 10 : 1;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (move) {
        e.preventDefault();
        const a = adj(selected);
        const patch = { x: (a.x ?? 0) + move[0], y: (a.y ?? 0) + move[1] };
        setLocal(selected, patch);
        send({ pw: "adjust", id: selected, device, patch });
      }
      if (e.key === "Escape") select(null);
    };

    const onMessage = (e: MessageEvent<ToShop>) => {
      if (e.origin !== location.origin || e.source !== parentWin || !e.data || typeof e.data !== "object") return;
      const m = e.data;
      if (m.pw === "state") {
        theme = m.theme; layout = m.layout;
        if (m.selected !== selected) { selected = m.selected; nameTag.textContent = selected ? movableLabel(selected) : ""; }
        settle();
        restyle();
      } else if (m.pw === "texts") texts = m.texts;
      else if (m.pw === "setText") {
        texts = { ...texts, [m.key]: m.value };
        document.querySelectorAll<HTMLElement>(`[data-edit="${CSS.escape(m.key)}"]`).forEach(el => { if (el !== editing) el.textContent = m.value; });
      } else if (m.pw === "reveal") shown(m.id)?.scrollIntoView({ block: "center", behavior: "smooth" });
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

    // wait for the entrance animations to finish, then tell the editor which parts this page has
    const hello = setTimeout(() => {
      settle();
      const ids = [...new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-move]")).map(el => el.dataset.move!))];
      send({ pw: "ready", device, ids });
    }, 1400);

    return () => {
      clearTimeout(hello);
      cancelAnimationFrame(raf);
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
      root.classList.remove("pw-visual");
      ui.remove();
      box.remove();
    };
  }
}
