import type { Metadata } from "next";

// Private pages stay out of Google (launch checklist).
export const metadata: Metadata = { title: "My account", robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
