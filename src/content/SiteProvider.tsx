"use client";

import { createContext, use, type ReactNode } from "react";
import { DEFAULT_CATALOG, QUANTITIES, withHelpers, type CatalogData } from "@/lib/catalog";
import { defaultContent, type Content } from "./registry";

/**
 * Live website text and catalog for client components. The root layout reads both on the server
 * (cached, refreshed the moment an admin saves) and hands them down here.
 */
type Site = { content: Content; catalog: ReturnType<typeof withHelpers> };
const SiteContext = createContext<Site | null>(null);

// Last value seen, for components rendered outside React's tree (the 3D canvas has its own renderer).
let latest: Site = { content: defaultContent(), catalog: withHelpers(DEFAULT_CATALOG) };

export function SiteProvider({ content, catalog, children }: { content: Content; catalog: CatalogData; children: ReactNode }) {
  const value: Site = { content, catalog: withHelpers(catalog) };
  latest = value;
  return <SiteContext value={value}>{children}</SiteContext>;
}

const useSite = () => use(SiteContext) ?? latest;
export const useContent = () => useSite().content;
export const useCatalog = () => useSite().catalog;

/** Fills {days}, {tolerance}, {company}, {address}, {email}, {phone} and {quantities} with the live values. */
export function fillTokens(text: string, c: Pick<CatalogData, "company" | "dispatchDays" | "qtyTolerance">) {
  const values: Record<string, string> = {
    days: String(c.dispatchDays),
    tolerance: c.qtyTolerance.toLocaleString("en-IN"),
    company: c.company.legal,
    address: c.company.address,
    email: c.company.email,
    phone: c.company.phone,
    quantities: QUANTITIES.map(q => q.toLocaleString("en-IN")).join(", "),
  };
  return text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
}

/** Hook form of fillTokens. */
export function useFill() {
  const c = useCatalog();
  return (text: string) => fillTokens(text, c);
}
