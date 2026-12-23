import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { ALERTS, type AlertKind } from "@/lib/team-alerts";
import { can, requireAdminPage } from "@/server/auth";
import { getDb, schema } from "@/server/db";
import { getEmailConfig } from "@/server/integrations";
import { TEAM_CHANNEL, getTeamAlerts } from "@/server/team-alerts";
import { getWhatsAppView } from "@/server/whatsapp";
import { TeamAlertsForm } from "@/components/admin/TeamAlertsEditor";
import { PageHeader, Status, Table, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Team alerts" };

export default async function TeamAlertsPage() {
  const admin = await requireAdminPage("updates.manage");
  await connection(); // fresh on every visit: settings and the latest alerts
  const m = schema.customerMessages;
  const [settings, wa, orderMail, artworkMail, recent] = await Promise.all([
    getTeamAlerts(), getWhatsAppView(), getEmailConfig({ event: "orders" }), getEmailConfig({ event: "artwork" }),
    getDb().select({ id: m.id, createdAt: m.createdAt, event: m.event, to: m.to, status: m.status, error: m.error, code: schema.orders.code })
      .from(m).leftJoin(schema.orders, eq(m.orderId, schema.orders.id)).where(eq(m.channel, TEAM_CHANNEL)).orderBy(desc(m.createdAt)).limit(20),
  ]);
  const names = new Map(Object.values(settings).flatMap(a => a.people.map(p => [p.mobile, p.name] as const)));
  return (
    <>
      <PageHeader eyebrow="Connections" title="Team alerts"
        intro="WhatsApp messages to your own team when an order or artwork comes in: who gets them and what they say." />
      <TeamAlertsForm initial={settings} ready={!!(wa.phoneNumberId && wa.accessToken)}
        emails={{ orders: orderMail?.to ?? null, artwork: artworkMail?.to ?? null }} canEditEmails={can(admin, "integrations.manage")} />
      <section className="mt-8">
        <h2 className="pw-h4 mb-3">Latest alerts</h2>
        {recent.length ? (
          <Table head={["When", "Order", "Alert", "To", "Status"]}>
            {recent.map(r => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td>{r.code ? <Link className="link-line font-bold" href={`/admin/orders/${r.code}`}>{r.code}</Link> : <span className="meta">test</span>}</td>
                <td>{ALERTS[r.event as AlertKind]?.label ?? r.event}</td>
                <td>{names.get(r.to) && <b className="block">{names.get(r.to)}</b>}{r.to}</td>
                <td><Status value={r.status} />{r.error && <span className="meta block max-w-[40ch]">{r.error}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="meta">No alerts sent yet.</p>}
      </section>
    </>
  );
}
