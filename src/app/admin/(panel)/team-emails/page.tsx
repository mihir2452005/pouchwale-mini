import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { requireAdminPage } from "@/server/auth";
import { getDb, schema } from "@/server/db";
import { TEAM_CHANNEL, getIntegrationsView, getTeamEmails } from "@/server/integrations";
import { razorpayHealth, type RazorpayHealth } from "@/server/payment-alerts";
import { TeamEmailsForm } from "@/components/admin/TeamEmailsEditor";
import { PageHeader, Status, Table, fmtDateTime } from "@/components/admin/ui";
import { STAGES, STAGE_LABEL } from "@/lib/production";
import { stageLogins } from "@/server/team-people";
import { TEAM_EVENT_LABEL, type TeamEvent } from "@/lib/team-emails";

export const metadata: Metadata = { title: "Team emails" };

export default async function TeamEmailsPage() {
  await requireAdminPage("integrations.manage");
  await connection(); // fresh on every visit: settings and the latest emails
  const m = schema.customerMessages;
  const [view, { payments }, health, factory, recent] = await Promise.all([
    getTeamEmails(), getIntegrationsView(), razorpayHealth(), stageLogins(),
    getDb().select({ id: m.id, createdAt: m.createdAt, event: m.event, to: m.to, subject: m.template, status: m.status, error: m.error, code: schema.orders.code })
      .from(m).leftJoin(schema.orders, eq(m.orderId, schema.orders.id)).where(eq(m.channel, TEAM_CHANNEL)).orderBy(desc(m.createdAt)).limit(15),
  ]);
  return (
    <>
      <PageHeader eyebrow="Connections" title="Team emails"
        intro="Who in your team gets an email when an order, artwork or request comes in, or when something goes wrong with Razorpay. Add a person, tick what they get, and save." />
      <RazorpayStatus on={payments.enabled} health={health} someone={view.people.some(p => p.gets.includes("payments"))} />
      <TeamEmailsForm initial={view} />
      <section className="stamp mt-6 grid gap-3 p-5 md:p-6">
        <h2 className="pw-h4">Sent without a tick</h2>
        <p className="meta">Each production stage is emailed when a job reaches it, at the address its people log in with. Dispatch also hears when the invoice is approved and when the delivery address changes. The designer gets their own orders the same way. Tick “{TEAM_EVENT_LABEL.production}” above for someone who should get all of these.</p>
        <ul className="grid gap-1">
          {STAGES.map(s => <li key={s} className="break-words"><b>{STAGE_LABEL[s]}:</b> {factory[s].length ? factory[s].map(x => `${x.name} (${x.email})`).join(", ") : <span className="font-bold text-pink">nobody yet. Add a login with this role in Users &amp; roles.</span>}</li>)}
        </ul>
        <p className="meta">“{TEAM_EVENT_LABEL.dispatch}” goes out at 10 am on working days: late orders, orders due, the jobs in Printing, Lamination, Slitting, Pouching and Dispatch, and everything that stands still. Each stage, the artwork manager, the designer and the accountant also get a list of what waits for them.</p>
      </section>
      <section className="mt-8">
        <h2 className="pw-h4 mb-3">Latest emails</h2>
        {recent.length ? (
          <Table head={["When", "Email", "Order", "To", "Status"]}>
            {recent.map(r => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
                <td><span className="font-bold">{TEAM_EVENT_LABEL[r.event as TeamEvent] ?? r.event}</span><span className="meta block max-w-[44ch] break-words">{r.subject}</span></td>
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

/** Whether Razorpay answers (checked every 5 minutes), and whether anyone would hear about it. */
function RazorpayStatus({ on, health, someone }: { on: boolean; health: RazorpayHealth | null; someone: boolean }) {
  return (
    <section className="stamp mb-6 grid gap-3 p-5 md:p-6" aria-label="Razorpay connection">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="pw-h4">Razorpay connection</h2>
        <span className={`rounded-full border-2 border-ink px-3 py-0.5 text-[13px] font-extrabold ${!on || !health ? "bg-white" : health.ok ? "bg-blue-tint" : "bg-pink-tint"}`}>
          {!on ? "Payments are off" : !health ? "Not checked yet" : health.ok ? "Working" : "Not working"}
        </span>
        {on && health && <span className="meta">Last checked {fmtDateTime(new Date(health.checkedAt))}{health.ok ? "" : `, down since ${fmtDateTime(new Date(health.since))}`}</span>}
      </div>
      {on && health && !health.ok && <p className="text-[15px] font-bold">{health.reason}</p>}
      <p className="meta">Checked every 5 minutes while payments are on. People ticked for “{TEAM_EVENT_LABEL.payments}” get an email when it stops, when it works again, and when a customer’s payment fails.</p>
      {!someone && <p role="alert" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">Nobody gets Razorpay problem emails yet. Tick “{TEAM_EVENT_LABEL.payments}” for someone below and save.</p>}
    </section>
  );
}
