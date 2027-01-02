import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { requireAdminPage } from "@/server/auth";
import { emailFrame } from "@/server/customer-mail";
import { getDb, schema } from "@/server/db";
import { getCustomerEmails } from "@/server/integrations";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { CustomerEmailsForm } from "@/components/admin/CustomerEmailsEditor";
import { PageHeader, Status, Table, fmtDateTime } from "@/components/admin/ui";
import { CUSTOMER_EMAILS, isCustomerEmail } from "@/lib/customer-emails";

export const metadata: Metadata = { title: "Customer emails" };

const labelOf = (event: string) => (isCustomerEmail(event) ? CUSTOMER_EMAILS[event].label : event === "orderConfirmed" ? CUSTOMER_EMAILS.orderConfirmed.label : event === "sampleKit" ? CUSTOMER_EMAILS.kitRequested.label : event);

export default async function CustomerEmailsPage() {
  const admin = await requireAdminPage("integrations.manage");
  await connection(); // fresh on every visit: settings and the latest emails
  const m = schema.customerMessages;
  const [view, content, pricing, recent] = await Promise.all([
    getCustomerEmails(), getContent(), getPricing(),
    getDb().select({ id: m.id, createdAt: m.createdAt, event: m.event, to: m.to, params: m.params, status: m.status, error: m.error, code: schema.orders.code })
      .from(m).leftJoin(schema.orders, eq(m.orderId, schema.orders.id)).where(eq(m.channel, "email")).orderBy(desc(m.createdAt)).limit(15),
  ]);
  return (
    <>
      <PageHeader eyebrow="Connections" title="Customer emails"
        intro="Tick the emails your customers should get, and press See and edit to change the words, the moving picture and the button. They go out by themselves when your team moves an order forward, to customers who gave an email address at checkout." />
      <CustomerEmailsForm initial={view} me={admin.email}
        frame={emailFrame(content, rulesOf(pricing))} logo={content.brand.logo ? `/api/v1/media/${content.brand.logo}` : "/brand/logo-full-pink.svg"} />
      <section className="mt-8">
        <h2 className="pw-h4 mb-3">Latest emails</h2>
        {recent.length ? (
          <Table head={["When", "Email", "Order", "To", "Status"]}>
            {recent.map(r => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td><span className="font-bold">{labelOf(r.event)}</span><span className="meta block max-w-[44ch] break-words">{r.params.at(-1)}</span></td>
                <td>{r.code ? <Link className="link-line font-bold" href={`/admin/orders/${r.code}`}>{r.code}</Link> : "-"}</td>
                <td className="break-words">{r.to}</td>
                <td><Status value={r.status} />{r.error && <span className="meta block max-w-[40ch] break-words">{r.error}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="meta">No emails to customers yet.</p>}
      </section>
    </>
  );
}
