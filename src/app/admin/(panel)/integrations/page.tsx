import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { requireAdminPage } from "@/server/auth";
import { getIntegrationsView } from "@/server/integrations";
import { PageHeader } from "@/components/admin/ui";
import { IntegrationsForm } from "@/components/admin/IntegrationsEditor";
import { PincodeDirectory } from "@/components/admin/PincodeDirectory";
import { getPincodeView } from "@/server/pincodes";
import { otpDemo } from "@/server/otp";
import { testingUnlimited } from "@/server/rate-limit";

export const metadata: Metadata = { title: "Payments, OTP & email" };

export default async function IntegrationsPage() {
  await requireAdminPage("integrations.manage");
  const [view, h] = await Promise.all([getIntegrationsView(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-site";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return (
    <>
      <PageHeader eyebrow="Connections" title="Payments, OTP & email"
        intro="Keys for Razorpay (payments), 2Factor, MSG91, Fast2SMS or miniOrange (mobile OTP), and the email account (SMTP, Google Workspace or Resend) that tells the team about new orders, sample kit requests and artwork. Secrets are stored encrypted and never shown again." />
      {otpDemo() && (
        <p role="status" className="mb-6 rounded-xl border-2 border-ink bg-yellow px-4 py-3 text-[15px] font-bold">
          OTP demo mode is on (OTP_DEMO=true): no SMS is sent and any 6 digits pass at checkout. Payments are not affected.
          Customers can&rsquo;t sign in to Your orders meanwhile. Remove OTP_DEMO from the server&rsquo;s environment before real customers order.
        </p>
      )}
      {testingUnlimited() && (
        <p role="status" className="mb-6 rounded-xl border-2 border-ink bg-yellow px-4 py-3 text-[15px] font-bold">
          Limits are off for testing (OTP_NO_SEND_LIMITS=true): one person can ask for any number of OTPs, sample kits and orders, and each OTP uses SMS balance.
          Remove OTP_NO_SEND_LIMITS from the server&rsquo;s environment before real customers order.
        </p>
      )}
      <IntegrationsForm initial={view} webhookUrl={`${proto}://${host}/api/v1/payments/razorpay/webhook`} />
      <Suspense fallback={<section className="stamp mt-6 p-5 md:p-6"><h2 className="pw-h4">Pincode directory</h2><p className="meta mt-2">Loading…</p></section>}>
        <Pincodes />
      </Suspense>
    </>
  );
}

/** Checks data.gov.in for a newer list (a few seconds at most), so it loads on its own. */
async function Pincodes() {
  await connection(); // fresh on every visit: it reads today's date and data.gov.in
  return <PincodeDirectory initial={await getPincodeView()} />;
}
