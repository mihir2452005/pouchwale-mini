"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** A link that opens one policy in the slide-in panel, on whatever page you are on (?legal=privacy|cookies|terms). */
export default function LegalLink({ doc, className, children }: { doc: string; className?: string; children: ReactNode }) {
  const path = usePathname();
  return <Link href={`${path}?legal=${doc}`} scroll={false} className={className}>{children}</Link>;
}
