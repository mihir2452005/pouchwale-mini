import type { Adjust, Device, LayoutMap, Theme } from "@/content/layout";

/**
 * Messages between Admin → Visual editor (the parent page) and the shop in its frame (VisualAgent).
 * Both are on the same site; each side checks the sender's origin and window.
 */

/** How a picked part looks now: text size (px), boldness, corner rounding (px), opacity. */
export type Look = { f: number; w: number; k: number; o: number };
export type Mode = "edit" | "use";

export type ToShop =
  | { pw: "state"; theme: Partial<Theme>; layout: LayoutMap; selected: string | null }
  | { pw: "texts"; texts: Record<string, string> }
  | { pw: "setText"; key: string; value: string }
  | { pw: "reveal"; id: string }
  | { pw: "mode"; mode: Mode }
  | { pw: "level"; level: number };

export type FromShop =
  | { pw: "ready"; device: Device; ids: string[]; names: Record<string, string>; path: string }
  | { pw: "device"; device: Device }
  | { pw: "present"; ids: string[] }
  | { pw: "select"; id: string | null; label: string; chain: { id: string; label: string }[]; level: number; editKeys: string[]; look: Look | null }
  | { pw: "adjust"; id: string; device: Device; patch: Adjust }
  | { pw: "text"; key: string; value: string }
  | { pw: "noWords" }
  | { pw: "undo" }
  | { pw: "redo" };

export const EDITOR_PATH = "/admin/visual";
