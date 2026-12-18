import type { Metadata } from "next";
import { headers } from "next/headers";
import { requireAdminPage } from "@/server/auth";
import { PHONE_FORMATS, getIntegrationsView } from "@/server/integrations";
import { PageHeader } from "@/components/admin/ui";
import { IntegrationsForm } from "@/components/admin/IntegrationsEditor";

export const metadata: Metadata = { title: "Payments & OTP" };

export default async function IntegrationsPage() {
  await requireAdminPage("integrations.manage");
  const [view, h] = await Promise.all([getIntegrationsView(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-site";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return (
    <>
      <PageHeader eyebrow="Connections" title="Payments & OTP"
        intro="Keys for Razorpay (payments) and miniOrange (mobile OTP). Secrets are stored encrypted and never shown again. For now the shop still uses the demo OTP and demo checkout: the switches take effect once the checkout and the sample kit form are connected to these keys." />
      <IntegrationsForm initial={view} webhookUrl={`${proto}://${host}/api/v1/payments/razorpay/webhook`} formats={PHONE_FORMATS} />
    </>
  );
}
