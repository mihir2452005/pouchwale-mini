import type { Metadata } from "next";

// The admin panel never appears in search engines.
export const metadata: Metadata = { title: { default: "Admin", template: "%s · Pouchwale Mini admin" }, robots: { index: false, follow: false } };

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-yellow-tint text-ink">{children}</div>;
}
