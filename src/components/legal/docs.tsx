"use client";

import type { ReactNode } from "react";
import RichText from "@/content/RichText";
import { useContent, useFill } from "@/content/SiteProvider";

/**
 * The three policies, in plain language, edited in Admin → Website content → Policy pages.
 * They are DRAFTS written from the rules Pouchwale Mini runs on today and need legal review before launch.
 */
export type LegalDocument = { id: "privacy" | "cookies" | "terms"; label: string; title: string; intro: string; sections: { title: string; body: ReactNode }[] };

const LABELS = { privacy: "Privacy", cookies: "Cookies", terms: "Terms" } as const;

export function useLegalDocs(): LegalDocument[] {
  const content = useContent();
  const fill = useFill();
  return (["privacy", "cookies", "terms"] as const).map(id => {
    const d = content[id];
    return {
      id, label: LABELS[id], title: fill(d.title), intro: fill(d.intro),
      sections: d.sections.map(s => ({ title: fill(s.title), body: <RichText text={s.body} className="space-y-3" /> })),
    };
  });
}
