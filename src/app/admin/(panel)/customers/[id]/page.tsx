import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { getCustomer } from "@/server/queries";
import { AppError } from "@/server/errors";
import { customerNo } from "@/lib/customer-no";
import { inr } from "@/lib/catalog";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";
import { CustomerEditor, CustomerLogins } from "@/components/admin/SmallEditors";
import { browserOf } from "@/lib/device";
import { AccessHistory } from "@/components/admin/AccessHistory";
import { customerSessionsOf } from "@/server/customer";
import { accessHistory } from "@/server/otp-history";
import { listCustomerLogs, logParamsFor } from "@/server/customer-logs";
import { CustomerLogTable } from "@/components/admin/CustomerLogTable";
import { journeyOf } from "@/server/journey-admin";
import { CustomerJourney } from "@/components/admin/CustomerJourney";

export const metadata: Metadata = { title: "Customer" };

const LOGS = 15;

async function load(id: string) {
  try { return await getCustomer(id); } catch (e) { if (e instanceof AppError && e.status === 404) notFound(); throw e; }
}

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage("customers.view");
  const c = await load((await params).id);
  const p = c.customer;
  const [open, history, journey, logs] = await Promise.all([customerSessionsOf(p.mobile), accessHistory(p.mobile), journeyOf(p.mobile, c.orderList, new Date(c.lastSeen)),
    listCustomerLogs({ mobile: p.mobile, ...logParamsFor(admin), limit: LOGS })]);
  const logins = open.map(s => ({
    id: s.id, createdAt: fmtDateTime(s.createdAt), lastSeenAt: fmtDateTime(s.lastSeenAt), ip: s.ip, device: browserOf(s.userAgent),
  }));
  const box = "rounded-[16px] border-2 border-ink bg-white p-4 shadow-pw-md";
  const stat = (label: string, value: string, jump?: string) => {
    const inside = <><span className="block text-[12px] font-extrabold uppercase tracking-[0.05em]">{label}</span><span className="h-display mt-2 block text-[30px] leading-none max-[374px]:text-[22px] tabular-nums">{value}</span></>;
    return jump
      ? <a href={jump} className={`${box} hover:bg-yellow-tint`}>{inside}<span className="mt-2 block text-[14px] font-bold underline underline-offset-4">See history</span></a>
      : <div className={box}>{inside}</div>;
  };

  return (
    <>
      <Link href="/admin/customers" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All customers</Link>
      <PageHeader eyebrow={`Customer since ${fmtDateTime(p.createdAt)}`} title={p.name || p.mobile} intro={`${customerNo(p.number)} · ${p.mobile}${p.email ? ` · ${p.email}` : ""} · first came through ${p.source === "order" ? "an order" : p.source === "sample_kit" ? "a sample kit request" : p.source === "sign_in" ? "verifying their mobile number" : "a call-back request"}`} />
      <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-4">
        {stat("Orders", String(c.orders))}{stat("Spent", inr(c.spent))}{stat("Kit requests", String(c.enquiries))}{stat("Times signed in", history.totals.signIns.toLocaleString("en-IN"), "#sign-ins")}{stat("OTPs sent", history.totals.sent.toLocaleString("en-IN"), "#otps")}{stat("Last order", c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "-")}
      </div>
      <CustomerJourney j={journey} />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4">Orders</h2>
            {c.orderList.length ? (
              <ul className="mt-4 grid gap-3">{c.orderList.map(o => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-ink p-3">
                  <div>{can(admin, "orders.view") ? <Link href={`/admin/orders/${o.code}`} className="link-line font-extrabold">{o.code}</Link> : <span className="font-extrabold">{o.code}</span>}
                    <span className="meta block">{fmtDateTime(o.placedAt)} · {o.pieces.toLocaleString("en-IN")} pouches</span></div>
                  <div className="flex items-center gap-3"><span className="font-extrabold tabular-nums">{inr(o.total)}</span><Status value={o.status} /></div>
                </li>))}</ul>
            ) : <p className="meta mt-3">No orders yet.</p>}
          </Card>
          <Card>
            <h2 className="pw-h4">Sample kits</h2>
            {c.leadList.length ? (
              <ul className="mt-4 grid gap-3">{c.leadList.map(l => (
                <li key={l.id} className="rounded-xl border-2 border-ink p-3">
                  <div className="flex flex-wrap justify-between gap-3"><span className="font-extrabold">{l.topic}</span><Status value={l.status} /></div>
                  <p className="meta mt-1">{l.ref} · {fmtDateTime(l.createdAt)}</p>
                  {l.message && <p className="mt-2 whitespace-pre-line text-[15px]">{l.message}</p>}
                </li>))}</ul>
            ) : <p className="meta mt-3">No requests.</p>}
          </Card>
        </div>
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4 mb-4">Details</h2>
            <CustomerEditor id={p.id} canEdit={can(admin, "customers.update")} initial={{ name: p.name ?? "", email: p.email ?? "", notes: p.notes ?? "" }} />
          </Card>
          <Card>
            <h2 className="pw-h4 mb-4">Signed in now</h2>
            <CustomerLogins id={p.id} canEdit={can(admin, "customers.update")} sessions={logins} />
          </Card>
        </div>
      </div>
      {logs.rows.length > 0 && (
        <section className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="pw-h4">Logs</h2>
            {logs.total > LOGS && p.number && <Link href={`/admin/customer-logs?q=${customerNo(p.number)}`} className="link-action text-[14px]">See all {logs.total.toLocaleString("en-IN")}</Link>}
          </div>
          <CustomerLogTable rows={logs.rows} seesOrders={can(admin, "orders.view")} oneCustomer />
        </section>
      )}
      <AccessHistory h={history} />
    </>
  );
}
