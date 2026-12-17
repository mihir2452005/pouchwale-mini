import type { Transition, Variants } from "framer-motion";

/**
 * Motion tokens and Framer Motion presets. The same numbers exist as CSS variables in globals.css
 * (--pw-dur-*, --pw-ease*) for plain CSS transitions; GSAP scroll and headline presets live in ./gsap.
 *
 * Hierarchy: micro (feedback) < base (components) < slow (panels, drawers) < section (scroll reveals) < cine (hero only).
 */
export const DUR = { micro: 0.14, base: 0.22, slow: 0.36, section: 0.6, cine: 0.9 } as const;
export const EASE = {
  out: [0.2, 0.8, 0.2, 1],
  bounce: [0.34, 1.56, 0.64, 1],
  inOut: [0.76, 0, 0.24, 1],
} as const satisfies Record<string, [number, number, number, number]>;

const t = (duration: number, ease: readonly number[] = EASE.out): Transition => ({ duration, ease: ease as [number, number, number, number] });
const from = (hidden: Variants[string], duration: number = DUR.slow, ease: readonly number[] = EASE.out): Variants => ({
  hidden,
  show: { opacity: 1, x: 0, y: 0, scale: 1, clipPath: "inset(0% 0% 0% 0%)", transition: t(duration, ease) },
});

export const fadeIn = from({ opacity: 0 }, DUR.base);
export const fadeUp = from({ opacity: 0, y: 24 });
export const fadeDown = from({ opacity: 0, y: -24 });
export const slideLeft = from({ opacity: 0, x: 32 });
export const slideRight = from({ opacity: 0, x: -32 });
export const scaleIn = from({ opacity: 0, scale: 0.9 }, DUR.slow, EASE.bounce);
/** colour-block wipe from the left: the brand's alternative to a cross-fade */
export const maskReveal = from({ clipPath: "inset(0% 100% 0% 0%)" }, DUR.section, EASE.inOut);

/** parent for any of the presets above: children arrive one after another */
export const staggerChildren: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.07, delayChildren: 0.04 } } };

/** dialogs and drawers: pass the edge the panel comes from */
export const modalTransition = (edge: "right" | "bottom" | "center" = "center"): Variants => ({
  hidden: edge === "center" ? { opacity: 0, scale: 0.94 } : edge === "right" ? { x: "100%" } : { y: "100%" },
  show: { opacity: 1, scale: 1, x: 0, y: 0, transition: t(DUR.slow) },
  exit: edge === "center" ? { opacity: 0, scale: 0.97, transition: t(DUR.base) } : { ...(edge === "right" ? { x: "100%" } : { y: "100%" }), transition: t(DUR.base) },
});

/** route change: the new page wipes up over the old one */
export const pageTransition: Variants = {
  hidden: { clipPath: "inset(100% 0% 0% 0%)" },
  show: { clipPath: "inset(0% 0% 0% 0%)", transition: t(DUR.section, EASE.inOut) },
};
