"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { isPolicyPath, type PolicyId } from "@/lib/nav";

/**
 * A link to a policy. On the shop it opens in the slide-in panel (?legal=...), so nobody loses their place. Search
 * engines, a new tab and the policy pages themselves go to the policy's own page.
 */
export default function LegalLink({ doc, className, children }: { doc: PolicyId; className?: string; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  return (
    <Link href={`/${doc}`} prefetch={false} className={className} onNavigate={e => {
      if (isPolicyPath(path)) return;
      e.preventDefault();
      router.push(`${path}?legal=${doc}`, { scroll: false });
    }}>{children}</Link>
  );
}
