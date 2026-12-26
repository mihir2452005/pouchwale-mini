"use client";

import { createContext, use, type ReactNode } from "react";
import { defaultContent, type Content } from "./registry";
import { DEFAULT_DIMS, DEFAULT_RULES, type Dims, type ShopRules, type SizeDims, type SizeId } from "@/lib/catalog";
import { fillTokens, namesFrom } from "./text";

export { fillTokens, namesFrom } from "./text";

/**
 * Live website text for client components. The shop's root layout reads it on the server
 * (cached, refreshed the moment an admin saves) and hands it down here.
 */
const ContentContext = createContext<Content | null>(null);
const DimsContext = createContext<SizeDims>(DEFAULT_DIMS);
const RulesContext = createContext<ShopRules>(DEFAULT_RULES);
const VersionContext = createContext("");
// Built-in wording, used if a component renders outside the provider (the admin panel's logo, for one).
const FALLBACK = defaultContent();

export function SiteProvider({ content, dims = DEFAULT_DIMS, rules = DEFAULT_RULES, version = "", children }: { content: Content; dims?: SizeDims; rules?: ShopRules; version?: string; children: ReactNode }) {
  return <ContentContext value={content}><DimsContext value={dims}><RulesContext value={rules}><VersionContext value={version}>{children}</VersionContext></RulesContext></DimsContext></ContentContext>;
}

/** Pouch sizes in mm as set in Admin → Prices: `useDims()("m")` → { w, h, g }. */
export function useDims(): (size: SizeId) => Dims {
  const all = use(DimsContext);
  return size => all[size];
}

/** Quantities on offer, the ± pieces allowance and the dispatch time, as set in Admin → Prices & sizes. */
export const useRules = () => use(RulesContext);

/** Fingerprint of the words, prices and sizes on this page: changes when it updates itself, so prices are asked for again. */
export const useSiteVersion = () => use(VersionContext);

export const useContent = () => use(ContentContext) ?? FALLBACK;

/** Fills {days}, {tolerance}, {company} and the other live values into admin-written text. */
export function useFill() {
  const c = useContent();
  const rules = useRules();
  return (text: string, vars?: Record<string, string | number>) => fillTokens(text, c, vars, rules);
}

/** Pouch, finish and size names as edited in Admin → Website content. */
export const useNames = () => namesFrom(useContent());
