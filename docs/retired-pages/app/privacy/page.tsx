import type { Metadata } from "next";
import Link from "next/link";
import LegalDoc from "@/components/layout/LegalDoc";
import { COMPANY } from "@/lib/catalog";

export const metadata: Metadata = { title: "Privacy policy", description: "What Pouchwale Mini collects, why, and how you stay in control of it." };

const mail = <a href={`mailto:${COMPANY.email}`} className="link-line text-ink">{COMPANY.email}</a>;

export default function PrivacyPage() {
  return (
    <LegalDoc current="/privacy" title={["Privacy", "policy."]}
      intro="What we collect, why we need it and how you stay in control — written for people, not lawyers."
      sections={[
        { title: "Who looks after your data", body: <p>{COMPANY.legal}, {COMPANY.address}, runs Pouchwale Mini and looks after the information you share here.</p> },
        { title: "What we collect", body: <ul className="space-y-2">
          <li>Your mobile number, to log you in with a one-time password.</li>
          <li>Your name, delivery address and pincode, to deliver your order.</li>
          <li>The artwork files you upload and the details of your orders.</li>
          <li>What you type into the call-back form on our contact page.</li>
        </ul> },
        { title: "Payments", body: <p>Payments are handled by Razorpay. We never see or store your card, UPI or bank details.</p> },
        { title: "How we use it", body: <p>To make and deliver your pouches, send order updates and ring you back when you ask us to. Nothing else.</p> },
        { title: "Who we share it with", body: <p>Only the partners who help us deliver: our courier for shipping and our payment provider for payments. Your information is never sold.</p> },
        { title: "Your choices", body: <p>You can ask to see, correct or delete the information we hold about you by writing to {mail}.</p> },
        { title: "Cookies and storage", body: <p>See our <Link href="/cookies" className="link-line text-ink">cookie policy</Link>.</p> },
        { title: "Still to confirm before launch", body: <p>The grievance officer’s name and contact, data retention periods and the governing courts.</p> },
      ]} />
  );
}
