/** What an address (?q, ?offset ...) may hold before it reaches the database: anyone can type anything there. */

/** Text without the null character, which Postgres refuses. */
export const cleanText = (v: string | null | undefined) => v?.replaceAll("\0", "");

/** ?offset as a whole number the database can take; anything else starts at the beginning. */
export function offsetFrom(v: string | null | undefined) {
  const n = Math.floor(Number(v));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
