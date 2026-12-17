import type { Metadata } from "next";
import Link from "next/link";
import LegalDoc from "@/components/layout/LegalDoc";
import { COMPANY, DISPATCH_WORKING_DAYS, QTY_TOLERANCE, QUANTITIES } from "@/lib/catalog";

export const metadata: Metadata = { title: "Terms & conditions", description: "The rules for ordering custom-printed pouches on Pouchwale Mini." };

const qtys = QUANTITIES.map(q => q.toLocaleString("en-IN")).join(", ");

export default function TermsPage() {
  return (
    <LegalDoc current="/terms" title={["Terms &", "conditions."]}
      intro="The rules for ordering on Pouchwale Mini, in plain words. Bulk and made-to-order PouchWale orders are quoted separately and carry their own terms."
      sections={[
        { title: "Who you are buying from", body: <p>Pouchwale Mini is run by {COMPANY.legal}, {COMPANY.address}. Questions: <a href={`mailto:${COMPANY.email}`} className="link-line text-ink">{COMPANY.email}</a> or {COMPANY.phone}.</p> },
        { title: "Orders and quantities", body: <>
          <p>You can order {qtys} pieces of any pouch, finish and size.</p>
          <p>Every print run varies a little, so orders are ±{QTY_TOLERANCE} pieces. If we make fewer, the missing pieces are refunded automatically. If we make more, everything ships together and the extras are billed by payment link after dispatch.</p>
        </> },
        { title: "Prices and payment", body: <p>Your price, GST and shipping are shown before you pay. Payment is taken online through Razorpay, and an order counts as paid only after our server verifies the payment.</p> },
        { title: "Your artwork", body: <>
          <p>You can upload artwork before or after payment. Uploading is not approval: our artwork team checks every file before printing.</p>
          <p>The words on your pouch are yours to check — spelling, claims and any information your product is required to carry.</p>
          <p>The 3D preview is illustrative. Screens cannot promise an exact colour match, and printed shades can differ slightly.</p>
        </> },
        { title: `The ${DISPATCH_WORKING_DAYS}-day dispatch promise`, body: <>
          <p>We dispatch within {DISPATCH_WORKING_DAYS} working days. The clock starts when our team approves your artwork and stops when your order is handed to the courier with an AWB number.</p>
          <p>If we miss it, you get a full refund of everything you paid — and you still receive your pouches. This does not apply if a delay is caused on your side (the clock restarts) or by events outside our control.</p>
        </> },
        { title: "Cancellations", body: <p>You can cancel within the cancellation window. The exact window will be published here before launch.</p> },
        { title: "Still to confirm before launch", body: <p>Claims windows for print defects and transit damage, the governing courts, and the grievance contact. See the <Link href="/help" className="link-line text-ink">Help centre</Link> for today’s answers.</p> },
      ]} />
  );
}
