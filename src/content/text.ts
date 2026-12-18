import { DISPATCH_WORKING_DAYS, QTY_TOLERANCE, QUANTITIES, type Config } from "@/lib/catalog";
import type { Content } from "./registry";

/** Helpers for admin-edited text, usable on the server and in the browser. */

/** Fills {days}, {tolerance}, {quantities}, {company}, {address}, {email} and {phone} with the live values, plus any `vars` given. */
export function fillTokens(text: string, c: Content, vars: Record<string, string | number> = {}) {
  const values: Record<string, string> = {
    days: String(DISPATCH_WORKING_DAYS),
    tolerance: QTY_TOLERANCE.toLocaleString("en-IN"),
    quantities: QUANTITIES.map(q => q.toLocaleString("en-IN")).join(", "),
    company: c.brand.legal,
    address: c.brand.address,
    email: c.brand.email,
    phone: c.brand.phone,
    ...Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v)])),
  };
  return text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
}

/** Names from Admin → Website content → Pouches, finishes & sizes. */
export function namesFrom(c: Content) {
  const p = c.products;
  const product = (id: string) => (id === "standup-zipper"
    ? { name: p.zipperName, short: p.zipperShort, tagline: p.zipperTagline, bestFor: p.zipperBestFor }
    : { name: p.standupName, short: p.standupShort, tagline: p.standupTagline, bestFor: p.standupBestFor });
  const finish = (id: string) => (id === "gloss" ? { name: p.glossName, note: p.glossNote } : { name: p.matteName, note: p.matteNote });
  const size = (id: string) => ({ s: p.sizeS, m: p.sizeM, l: p.sizeL } as Record<string, string>)[id] ?? id;
  const describe = (cfg: Pick<Config, "product" | "finish" | "size" | "qty">) =>
    `${product(cfg.product).short} · ${size(cfg.size)} · ${finish(cfg.finish).name} · ${cfg.qty.toLocaleString("en-IN")} pcs`;
  return { product, finish, size, describe };
}

/** "tel:" link from the phone number as written. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
