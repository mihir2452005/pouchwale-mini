/**
 * What the safety check (src/server/pdf-check.ts) can find in a customer's PDF or AI file, in the team's words. Normal artwork has
 * none of these. It is not a virus scanner: a file with nothing found can still be harmful.
 */
export const ARTWORK_RISKS = {
  script: "It has a hidden script that can run when the file is opened.",
  launch: "It can open a program or another file on the computer.",
  files: "Other files are hidden inside it.",
  send: "It can send details from the computer to a website.",
  media: "It has video, sound or an interactive form inside.",
  locked: "It is protected or has a password.",
  unread: "Part of it is packed in an unusual way and couldn't be checked.",
  big: "It is too big to be checked.",
  format: "CorelDRAW files and very old Illustrator files can't be checked or shown here.",
} as const;
export type ArtworkRisk = keyof typeof ARTWORK_RISKS;

export const isArtworkRisk = (v: string): v is ArtworkRisk => v in ARTWORK_RISKS;
/** Couldn't be looked into, as against something found in it. */
const UNSEEN: readonly string[] = ["locked", "unread", "big", "format"];
/** Nothing odd about the file: it is only of a kind that can't be looked into (every CDR). */
export const onlyFormat = (risks: readonly string[]) => risks.length === 1 && risks[0] === "format";
export const foundSomething = (risks: readonly string[]) => risks.some(r => !UNSEEN.includes(r));
