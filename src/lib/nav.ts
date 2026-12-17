/**
 * Site map. The whole site is one page of three slides: intro, free sample kit and order (design + checkout).
 * The policies open in a slide-in panel, never a page of their own.
 */

/** The three slides, in page order: [element id, label]. */
export const SECTIONS = [
  ["intro", "Intro"],
  ["sample-kit", "Free sample kit"],
  ["order", "Order"],
] as const;

/** Policies: [?legal= id, label]. They open in the slide-in panel on the current page. */
export const LEGAL = [
  ["privacy", "Privacy policy"],
  ["cookies", "Cookie policy"],
  ["terms", "Terms & conditions"],
] as const;
