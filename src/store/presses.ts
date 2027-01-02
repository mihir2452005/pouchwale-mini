import type { Press } from "@/lib/slide-map";

/** Buttons pressed on this page and not told to our site yet; JourneyTime sends them. */
export type Pressed = { press: Press; at: number };
const MAX = 60;
let waiting: Pressed[] = [];

export const pressed = (press: Press) => { waiting = [...waiting, { press, at: Date.now() }].slice(-MAX); };
export const takePresses = () => waiting.splice(0, 30);
/** They did not arrive: told again with the next report. */
export const returnPresses = (list: Pressed[]) => { waiting = [...list, ...waiting].slice(-MAX); };
