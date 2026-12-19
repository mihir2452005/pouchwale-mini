import { DEFAULT_RULES, variantsOf, type Config, type ShopRules } from "@/lib/catalog";
import type { Content } from "./registry";

/** Helpers for admin-edited text, usable on the server and in the browser. */

/** Fills {days}, {tolerance}, {quantities}, {minQty}, {maxQty}, {maxMb}, {variantPcs}, {approvalDays}, {company}, {address}, {email} and {phone} with the live values, plus any `vars` given. */
export function fillTokens(text: string, c: Content, vars: Record<string, string | number> = {}, rules: ShopRules = DEFAULT_RULES) {
  const values: Record<string, string> = {
    days: String(rules.dispatchDays),
    maxMb: rules.artworkMaxMb.toLocaleString("en-IN"),
    variantPcs: rules.variantPcs.toLocaleString("en-IN"),
    approvalDays: String(rules.approvalDays),
    tolerance: rules.tolerance.toLocaleString("en-IN"),
    quantities: rules.quantities.map(q => q.toLocaleString("en-IN")).join(", "),
    minQty: (rules.quantities[0] ?? 0).toLocaleString("en-IN"),
    maxQty: (rules.quantities.at(-1) ?? 0).toLocaleString("en-IN"),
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
  const pcs = (qty: number) => p.pcs.replace(/\{qty\}/g, qty.toLocaleString("en-IN"));
  const designs = (n: number) => (n === 1 ? p.designOne : p.designMany).replace(/\{n\}/g, String(n));
  const describe = (cfg: Pick<Config, "product" | "finish" | "size" | "qty" | "variants">) =>
    `${product(cfg.product).short} · ${size(cfg.size)} · ${finish(cfg.finish).name} · ${pcs(cfg.qty)}${variantsOf(cfg) > 1 ? ` · ${designs(variantsOf(cfg))}` : ""}`;
  return { product, finish, size, pcs, designs, describe };
}

/** "tel:" link from the phone number as written. */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
