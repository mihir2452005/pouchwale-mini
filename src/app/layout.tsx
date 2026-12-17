import type { Metadata } from "next";
import { Mada, Mulish } from "next/font/google";
import "./globals.css";
import { SiteProvider } from "@/content/SiteProvider";
import { getCatalog, getContent } from "@/server/site";

// Brand pairing: Mada 900 capitals for headlines and figures, Mulish for everything you read or press.
const mada = Mada({ variable: "--font-mada", subsets: ["latin"], weight: ["900"] });
const mulish = Mulish({ variable: "--font-mulish", subsets: ["latin"], weight: ["500", "600", "700", "800"] });

export async function generateMetadata(): Promise<Metadata> {
  const { site } = await getContent();
  return {
    title: { default: site.title, template: "%s · Pouchwale Mini" },
    description: site.description,
    // Staging preview: keep it out of search engines until launch.
    robots: { index: false, follow: false },
  };
}

/** Shared by the shop (app/(site)) and the admin panel (app/admin): fonts, styles and the live text and catalog. */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [content, catalog] = await Promise.all([getContent(), getCatalog()]);
  return (
    <html lang="en" className={`${mada.variable} ${mulish.variable}`} suppressHydrationWarning>
      <body className="min-h-screen">
        <SiteProvider content={content} catalog={catalog}>{children}</SiteProvider>
      </body>
    </html>
  );
}
