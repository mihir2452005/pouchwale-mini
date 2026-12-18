"use client";

import { createContext, use, type ReactNode } from "react";
import { defaultContent, type Content } from "./registry";
import { fillTokens, namesFrom } from "./text";

export { fillTokens, namesFrom, telHref } from "./text";

/**
 * Live website text for client components. The shop's root layout reads it on the server
 * (cached, refreshed the moment an admin saves) and hands it down here.
 */
const ContentContext = createContext<Content | null>(null);
// Built-in wording, used if a component renders outside the provider (the admin panel's logo, for one).
const FALLBACK = defaultContent();

export function SiteProvider({ content, children }: { content: Content; children: ReactNode }) {
  return <ContentContext value={content}>{children}</ContentContext>;
}

export const useContent = () => use(ContentContext) ?? FALLBACK;

/** Fills {days}, {tolerance}, {company} and the other live values into admin-written text. */
export function useFill() {
  const c = useContent();
  return (text: string, vars?: Record<string, string | number>) => fillTokens(text, c, vars);
}

/** Pouch, finish and size names as edited in Admin → Website content. */
export const useNames = () => namesFrom(useContent());
