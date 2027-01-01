/**
 * Two people editing the same screen: what one saves must not undo what the other saved meanwhile. The form sends what
 * it showed when it was opened (`was`), and that is compared with what is saved now.
 */

/** One text for equal values, whatever the order of their keys: the database gives keys back in its own order. */
const canon = (v: unknown): string => JSON.stringify(v ?? null, (_, x) => {
  if (typeof x === "number") return Math.round(x * 1e6) / 1e6;
  if (!x || typeof x !== "object" || Array.isArray(x)) return x;
  return Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined && y !== null && y !== "").sort(([a], [b]) => (a < b ? -1 : 1)));
});
export const same = (a: unknown, b: unknown) => canon(a) === canon(b);

type Fields = Record<string, unknown>;
export const isGroup = (v: unknown): v is Fields => Boolean(v) && typeof v === "object" && !Array.isArray(v);
/** A form with groups in it as one list of fields ("otp.enabled"), and back. A list of values counts as one field. */
export const flat = (v: Fields, at = ""): Fields =>
  Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (isGroup(x) ? Object.entries(flat(x, `${at}${k}.`)) : [[`${at}${k}`, x]])));
export function unflat(fields: Fields): Fields {
  const out: Fields = {};
  for (const [path, x] of Object.entries(fields)) {
    const keys = path.split("."), last = keys.pop()!;
    let at = out;
    for (const k of keys) at = (at[k] ??= {}) as Fields;
    at[last] = x;
  }
  return out;
}

/**
 * Field by field: one that was not touched keeps what is saved now, a touched one gets what was typed.
 * `clash`: fields that both changed, each to something else. `others`: whether something of theirs was kept.
 */
export function mergeFields(typed: Fields, was: Fields, now: Fields) {
  const value: Fields = { ...now }, clash: string[] = [];
  let others = false;
  for (const k of new Set([...Object.keys(typed), ...Object.keys(was), ...Object.keys(now)])) {
    const moved = !same(now[k], was[k]);
    if (same(typed[k], was[k])) others ||= moved;
    else if (same(typed[k], now[k])) continue;
    else if (moved) clash.push(k);
    else if (k in typed) value[k] = typed[k];
    else delete value[k];
  }
  return { value, clash, others };
}
