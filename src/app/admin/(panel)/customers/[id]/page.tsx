import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { getCustomer } from "@/server/queries";
import { AppError } from "@/server/errors";
import { inr } from "@/lib/catalog";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";
import { CustomerEditor, CustomerLogins } from "@/components/admin/SmallEditors";
import { customerSessionsOf } from "@/server/customer";

export const metadata: Metadata = { title: "Customer" };

async function load(id: string) {
  try { return await getCustomer(id); } catch (e) { if (e instanceof AppError && e.status === 404) notFound(); throw e; }
}

/** "Chrome on Android" from a browser's user agent; enough to tell a customer's devices apart. */
function deviceOf(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "an unknown system";
  return `${browser} on ${os}`;
}

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage("customers.view");
  const c = await load((await params).id);
  const p = c.customer;
  const logins = (await customerSessionsOf(p.mobile)).map(s => ({
    id: s.id, createdAt: fmtDateTime(s.createdAt), lastSeenAt: fmtDateTime(s.lastSeenAt), ip: s.ip, device: deviceOf(s.userAgent),
  }));
  const stat = (label: string, value: string) => (
    <div className="rounded-[16px] border-2 border-ink bg-white p-4 shadow-pw-md"><p className="text-[12px] font-extrabold uppercase tracking-[0.05em]">{label}</p><p className="h-display mt-2 text-[30px] leading-none tabular-nums">{value}</p></div>
  );

  return (
    <>
      <Link href="/admin/customers" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All customers</Link>
      <PageHeader eyebrow={`Customer since ${fmtDateTime(p.createdAt)}`} title={p.name || p.mobile} intro={`${p.mobile}${p.email ? ` · ${p.email}` : ""} · first came through ${p.source === "order" ? "an order" : p.source === "sample_kit" ? "a sample kit request" : "a call-back request"}`} />
      <div className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4">
        {stat("Orders", String(c.orders))}{stat("Spent", inr(c.spent))}{stat("Kit requests", String(c.enquiries))}{stat("Last order", c.lastOrderAt ? new Date(c.lastOrderAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—")}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4">Orders</h2>
            {c.orderList.length ? (
              <ul className="mt-4 grid gap-3">{c.orderList.map(o => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-ink p-3">
                  <div>{can(admin, "orders.view") ? <Link href={`/admin/orders/${o.code}`} className="link-line font-extrabold">{o.code}</Link> : <span className="font-extrabold">{o.code}</span>}
                    <span className="meta block">{fmtDateTime(o.placedAt)} · {o.pieces.toLocaleString("en-IN")} pcs</span></div>
                  <div className="flex items-center gap-3"><span className="font-extrabold tabular-nums">{inr(o.total)}</span><Status value={o.status} /></div>
                </li>))}</ul>
            ) : <p className="meta mt-3">No orders yet.</p>}
          </Card>
          <Card>
            <h2 className="pw-h4">Sample kits & enquiries</h2>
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
            <h2 className="pw-h4 mb-4">Your orders logins</h2>
            <CustomerLogins id={p.id} canEdit={can(admin, "customers.update")} sessions={logins} />
          </Card>
        </div>
      </div>
    </>
  );
}
