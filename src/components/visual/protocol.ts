import type { Adjust, Device, LayoutMap, Theme } from "@/content/layout";

/**
 * Messages between Admin → Visual editor (the parent page) and the shop in its frame (VisualAgent).
 * Both are on the same site; each side checks the sender's origin and window.
 */
export type ToShop =
  | { pw: "state"; theme: Partial<Theme>; layout: LayoutMap; selected: string | null }
  | { pw: "texts"; texts: Record<string, string> }
  | { pw: "setText"; key: string; value: string }
  | { pw: "reveal"; id: string };

export type FromShop =
  | { pw: "ready"; device: Device; ids: string[] }
  | { pw: "device"; device: Device }
  | { pw: "select"; id: string | null; editKey: string | null }
  | { pw: "adjust"; id: string; device: Device; patch: Adjust }
  | { pw: "text"; key: string; value: string }
  | { pw: "undo" }
  | { pw: "redo" };

export const EDITOR_PATH = "/admin/visual";
