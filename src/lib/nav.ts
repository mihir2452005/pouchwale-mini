/**
 * Site map. The whole site is one page of three slides: intro, free sample kit and order (design + checkout).
 * The policies open in a slide-in panel; each also has a page of its own (/privacy, /cookies, /terms) for search engines.
 */

/** The three slides, in page order: [element id, label]. */
export const SECTIONS = [
  ["intro", "Intro"],
  ["sample-kit", "Free sample kit"],
  ["order", "Order"],
] as const;

/** Policies: [?legal= id and page address, label]. */
export const LEGAL = [
  ["privacy", "Privacy policy"],
  ["cookies", "Cookie policy"],
  ["terms", "Terms & conditions"],
] as const;

export type PolicyId = (typeof LEGAL)[number][0];
export const isPolicyPath = (path: string) => LEGAL.some(([id]) => path === `/${id}`);
