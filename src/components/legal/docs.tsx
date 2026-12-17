import type { ReactNode } from "react";
import Link from "next/link";
import LegalLink from "./LegalLink";
import { COMPANY, DISPATCH_WORKING_DAYS, QTY_TOLERANCE, QUANTITIES } from "@/lib/catalog";

/**
 * The three policies, in plain language. Every one is a DRAFT written from the rules Pouchwale Mini runs on today;
 * they need legal review before launch.
 */
export type LegalDocument = { id: string; label: string; title: string; intro: string; sections: { title: string; body: ReactNode }[] };

const mail = <a href={`mailto:${COMPANY.email}`} className="link-line text-ink">{COMPANY.email}</a>;
const qtys = QUANTITIES.map(q => q.toLocaleString("en-IN")).join(", ");

export const DOCS: LegalDocument[] = [
  {
    id: "privacy", label: "Privacy", title: "Privacy policy",
    intro: "What we collect, why we need it and how you stay in control — written for people, not lawyers.",
    sections: [
        { title: "Who looks after your data", body: <p>{COMPANY.legal}, {COMPANY.address}, runs Pouchwale Mini and looks after the information you share here.</p> },
        { title: "What we collect", body: <ul className="space-y-2">
          <li>Your mobile number, to log you in with a one-time password.</li>
          <li>Your name, delivery address and pincode, to deliver your order.</li>
          <li>The artwork files you upload and the details of your orders.</li>
          <li>What you type into the call-back form on our home page.</li>
        </ul> },
        { title: "Payments", body: <p>Payments are handled by Razorpay. We never see or store your card, UPI or bank details.</p> },
        { title: "How we use it", body: <p>To make and deliver your pouches, send order updates and ring you back when you ask us to. Nothing else.</p> },
        { title: "Who we share it with", body: <p>Only the partners who help us deliver: our courier for shipping and our payment provider for payments. Your information is never sold.</p> },
        { title: "Your choices", body: <p>You can ask to see, correct or delete the information we hold about you by writing to {mail}.</p> },
        { title: "Cookies and storage", body: <p>See our <LegalLink doc="cookies" className="link-line text-ink">cookie policy</LegalLink>.</p> },
        { title: "Still to confirm before launch", body: <p>The grievance officer’s name and contact, data retention periods and the governing courts.</p> },],
  },
  {
    id: "cookies", label: "Cookies", title: "Cookie policy",
    intro: "Short version: no advertising or tracking cookies. We only keep what makes the shop work.",
    sections: [
        { title: "What we store in your browser", body: <ul className="space-y-2">
          <li>Your cart, so it is still there when you come back.</li>
          <li>Your recent orders on this device, for quick tracking.</li>
          <li>A note that you have watched the intro film, so it does not play again.</li>
        </ul> },
        { title: "Where it lives", body: <p>These are kept in your browser’s local storage on your device. They are not sent to us with every page, and clearing your browser data removes them.</p> },
        { title: "What we don’t use", body: <p>No advertising cookies, no third-party tracking and no analytics today.</p> },
        { title: "If this changes", body: <p>If we add analytics or login sessions, we will list them here first and ask for your consent where the law requires it.</p> },],
  },
  {
    id: "terms", label: "Terms", title: "Terms & conditions",
    intro: "The rules for ordering on Pouchwale Mini, in plain words. Bulk and made-to-order PouchWale orders are quoted separately and carry their own terms.",
    sections: [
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
        { title: "Still to confirm before launch", body: <p>Claims windows for print defects and transit damage, the governing courts, and the grievance contact. See the <Link href="/#faq" className="link-line text-ink">questions on the home page</Link> for today’s answers.</p> },],
  },
];
