"use client";

import type { ReactNode } from "react";
import RichText from "@/content/RichText";
import { useContent, useFill } from "@/content/SiteProvider";

/**
 * The three policies, in plain language. Every one is a DRAFT written from the rules Pouchwale Mini runs on today;
 * they need legal review before launch. The wording lives in Admin → Website content → Policies
 * (src/content/registry.ts holds today's text as the default).
 */
export type LegalDocument = { id: string; label: string; title: string; intro: string; sections: { title: string; body: ReactNode }[] };

export function useLegalDocs(): LegalDocument[] {
  const { legal: t } = useContent();
  const fill = useFill();
  const doc = (id: string, label: string, title: string, intro: string, sections: { title: string; body: string }[]): LegalDocument => ({
    id, label, title, intro: fill(intro),
    sections: sections.map(s => ({ title: fill(s.title), body: <RichText text={s.body} className="space-y-3" /> })),
  });
  return [
    doc("privacy", t.privacyTab, t.privacyTitle, t.privacyIntro, t.privacy),
    doc("cookies", t.cookiesTab, t.cookiesTitle, t.cookiesIntro, t.cookies),
    doc("terms", t.termsTab, t.termsTitle, t.termsIntro, t.terms),
  ];
}
