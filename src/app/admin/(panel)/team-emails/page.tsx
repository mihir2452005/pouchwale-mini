import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { requireAdminPage } from "@/server/auth";
import { getDb, schema } from "@/server/db";
import { TEAM_CHANNEL, getTeamEmails } from "@/server/integrations";
import { TeamEmailsForm } from "@/components/admin/TeamEmailsEditor";
import { PageHeader, Status, Table, fmtDateTime } from "@/components/admin/ui";
import { TEAM_EVENT_LABEL, type TeamEvent } from "@/lib/team-emails";

export const metadata: Metadata = { title: "Team emails" };

export default async function TeamEmailsPage() {
  await requireAdminPage("integrations.manage");
  await connection(); // fresh on every visit: settings and the latest emails
  const m = schema.customerMessages;
  const [view, recent] = await Promise.all([
    getTeamEmails(),
    getDb().select({ id: m.id, createdAt: m.createdAt, event: m.event, to: m.to, status: m.status, error: m.error, code: schema.orders.code })
      .from(m).leftJoin(schema.orders, eq(m.orderId, schema.orders.id)).where(eq(m.channel, TEAM_CHANNEL)).orderBy(desc(m.createdAt)).limit(15),
  ]);
  return (
    <>
      <PageHeader eyebrow="Connections" title="Team emails"
        intro="Who in your team gets an email when an order, artwork or request comes in. Add a person, tick what they get, and save." />
      <TeamEmailsForm initial={view} />
      <section className="mt-8">
        <h2 className="pw-h4 mb-3">Latest emails</h2>
        {recent.length ? (
          <Table head={["When", "Email", "Order", "To", "Status"]}>
            {recent.map(r => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td>{TEAM_EVENT_LABEL[r.event as TeamEvent] ?? r.event}</td>
                <td>{r.code ? <Link className="link-line font-bold" href={`/admin/orders/${r.code}`}>{r.code}</Link> : "-"}</td>
                <td className="break-words">{r.to}</td>
                <td><Status value={r.status} />{r.error && <span className="meta block max-w-[40ch] break-words">{r.error}</span>}</td>
              </tr>
            ))}
          </Table>
        ) : <p className="meta">No team emails yet.</p>}
      </section>
    </>
  );
}
