import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { desc, eq, ne } from "drizzle-orm";
import { requireAdminPage } from "@/server/auth";
import { getDb, schema } from "@/server/db";
import { TEAM_CHANNEL } from "@/server/integrations";
import { UPDATE_EVENTS, UPDATE_EVENT_KEYS, UPDATE_VARIABLES, getWhatsAppView, siteLink } from "@/server/whatsapp";
import { PageHeader, Status, Table, fmtDateTime } from "@/components/admin/ui";
import { UpdatesForm } from "@/components/admin/UpdatesEditor";

export const metadata: Metadata = { title: "Customer updates" };

/** The address Meta calls with delivery reports: this server (v1, where the database is), never the live website. */
const base = () => (process.env.ADMIN_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").replace(/\/+$/, "");

export default async function UpdatesPage() {
  await requireAdminPage("updates.manage");
  await connection(); // fresh on every visit: settings and the latest messages
  const m = schema.customerMessages;
  const [view, recent] = await Promise.all([
    getWhatsAppView(),
    getDb().select({ id: m.id, createdAt: m.createdAt, event: m.event, to: m.to, status: m.status, error: m.error, template: m.template, code: schema.orders.code })
      .from(m).leftJoin(schema.orders, eq(m.orderId, schema.orders.id)).where(ne(m.channel, TEAM_CHANNEL)).orderBy(desc(m.createdAt)).limit(30),
  ]);
  const label = (e: string) => view.events[e as keyof typeof view.events]?.label ?? (e === "sampleKit" ? "Sample kit asked for" : e);
  return (
    <>
      <PageHeader eyebrow="Connections" title="Customer updates"
        intro="WhatsApp messages to customers about their order: the Meta keys, which moments send a message, and the approved template each one uses. Every message is listed on its order." />
      <p className="mb-6 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px]">Customers also get these updates by email: choose which ones in <Link className="link-line font-bold" href="/admin/customer-emails">Customer emails</Link>.</p>
      <UpdatesForm initial={view} ordersUrl={siteLink()} webhookUrl={`${base()}/api/v1/whatsapp/webhook`}
        moments={UPDATE_EVENT_KEYS.map(k => ({ key: k, label: UPDATE_EVENTS[k].label, when: UPDATE_EVENTS[k].when }))}
        variables={Object.entries(UPDATE_VARIABLES)} />
      <section className="mt-8">
        <h2 className="pw-h4 mb-3">Latest messages</h2>
        {recent.length ? (
          <Table head={["When", "Order", "Moment", "To", "Status"]}>
            {recent.map(r => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td>{r.code ? <Link className="link-line font-bold" href={`/admin/orders/${r.code}`}>{r.code}</Link> : <span className="meta">{r.event === "sampleKit" ? "Sample kit" : "test"}</span>}</td>
                <td>{label(r.event)}<span className="meta block font-mono">{r.template}</span></td>
                <td>{r.to}</td>
                <td><Status value={r.status} />{r.error && <span className="meta block max-w-[40ch]">{r.error}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="meta">No messages yet.</p>}
      </section>
    </>
  );
}
