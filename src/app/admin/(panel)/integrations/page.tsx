import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireAdminPage } from "@/server/auth";
import { getIntegrationsView } from "@/server/integrations";
import { PageHeader } from "@/components/admin/ui";
import { IntegrationsForm } from "@/components/admin/IntegrationsEditor";

export const metadata: Metadata = { title: "Payments, OTP & email" };

export default async function IntegrationsPage() {
  await requireAdminPage("integrations.manage");
  const [view, h] = await Promise.all([getIntegrationsView(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-site";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return (
    <>
      <PageHeader eyebrow="Connections" title="Payments, OTP & email"
        intro="Keys for Razorpay (payments), miniOrange (mobile OTP), and the email account (Google Workspace or Resend) that tells the team about new orders, sample kit requests and artwork. Secrets are stored encrypted and never shown again." />
      <IntegrationsForm initial={view} webhookUrl={`${proto}://${host}/api/v1/payments/razorpay/webhook`} />
    </>
  );
}
