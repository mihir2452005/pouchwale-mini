/**
 * Offline GSTIN check: shape, state code and the 15th check character.
 * It proves the number is well formed, not that it is registered or active;
 * that needs a lookup against the GST network (see docs/gstin-verification.md).
 */
const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** valid state / UT codes 01–38, plus 97 (other territory) and 99 (centre jurisdiction) */
const stateOk = (code: number) => (code >= 1 && code <= 38) || code === 97 || code === 99;

/** the GST network's mod-36 check character for the first 14 characters */
function checkChar(first14: string) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

export function isValidGstin(raw: string) {
  const g = raw.trim().toUpperCase();
  return SHAPE.test(g) && stateOk(Number(g.slice(0, 2))) && checkChar(g) === g[14];
}
