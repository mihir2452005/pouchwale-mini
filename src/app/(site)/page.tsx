import type { Metadata } from "next";
import Hero from "@/components/hero/Hero";
import SampleKit from "@/components/slides/SampleKit";
import OrderSlide from "@/components/slides/OrderSlide";
import Checkout from "@/components/checkout/Checkout";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";
import { SHARE_IMAGE, SITE_URL } from "@/lib/seo";

// one address for the shop: "/?legal=privacy" and the like count as this page, not as copies of it
export const metadata: Metadata = { alternates: { canonical: "/" } };

/**
 * What search engines read about the business and the product (schema.org JSON-LD):
 * the company, the website, and the printed pouch with its price range per piece (GST included) in rupees.
 */
async function StructuredData() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  const { brand, site } = content;
  const name = fill(site.titleTemplate);
  const prices = Object.values(pricing.perPiece).map(p => (p * (1 + pricing.gstRate)) / 100);
  const org = `${SITE_URL}/#organization`;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization", "@id": org, name, legalName: brand.legal, url: `${SITE_URL}/`,
        logo: `${SITE_URL}/brand/logo-pink.png`, email: brand.email, telephone: brand.phone.replace(/[^\d+]/g, ""),
        address: { "@type": "PostalAddress", streetAddress: brand.address, addressCountry: "IN" },
      },
      { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: `${SITE_URL}/`, name, publisher: { "@id": org }, inLanguage: "en-IN" },
      {
        "@type": "Product", name: "Custom printed stand-up pouches", brand: { "@type": "Brand", name },
        description: fill(site.description), image: `${SITE_URL}${SHARE_IMAGE.url}`, url: `${SITE_URL}/#order`,
        ...(prices.length && {
          offers: {
            "@type": "AggregateOffer", priceCurrency: "INR", offerCount: prices.length,
            lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2),
            availability: "https://schema.org/InStock", seller: { "@id": org },
            eligibleQuantity: { "@type": "QuantitativeValue", minValue: pricing.quantities[0], unitText: "pieces" },
          },
        }),
      },
    ],
  };
  // "<" is escaped so no text from the admin can close the script tag
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

/**
 * The whole site, three slides, each exactly one screen tall: 1 intro, 2 the free sample kit, 3 order (design the pouch).
 * Checkout is a full-screen panel that opens over the page from the cart.
 */
export default function Home() {
  return (
    <>
      <StructuredData />
      <Hero />
      <SampleKit />
      <OrderSlide />
      <Checkout />
    </>
  );
}
