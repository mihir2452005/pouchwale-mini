import type { Metadata } from "next";
import Link from "next/link";
import { getSummary, rangeFromDays } from "@/server/analytics";
import { requireAdminPage, can } from "@/server/auth";
import { inr, finishOf, productOf, sizeOf, type FinishId, type ProductId, type SizeId } from "@/lib/catalog";
import { PERMISSIONS, isPermission } from "@/server/permissions";
import { Card, Empty, PageHeader, Status, readParams } from "@/components/admin/ui";
import { BarList, ColumnChart } from "@/components/admin/Charts";

export const metadata: Metadata = { title: "Dashboard" };

const RANGES = [7, 30, 90, 365];
const n = (v: number) => v.toLocaleString("en-IN");
const shortInr = (paise: number) => {
  const r = paise / 100;
  return r >= 1e7 ? `₹${(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${(r / 1e5).toFixed(1)}L` : r >= 1e3 ? `₹${(r / 1e3).toFixed(1)}k` : `₹${Math.round(r)}`;
};
const change = (now: number, before: number) => (before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}% vs previous` : now ? "new this period" : "");

function Kpi({ label, value, note, tone = "bg-white" }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className={`rounded-[16px] border-2 border-ink p-5 shadow-pw-md ${tone}`}>
      <p className="text-[12px] font-extrabold uppercase tracking-[0.05em]">{label}</p>
      <p className="h-display mt-3 text-[40px] leading-none tabular-nums">{value}</p>
      {note && <p className="mt-2 text-[13px] font-bold text-fg2">{note}</p>}
    </div>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage();
  const { get } = await readParams(searchParams);
  const denied = get("denied");

  if (!can(admin, "dashboard.view")) {
    return (
      <>
        <PageHeader eyebrow={`Hello, ${admin.name.split(" ")[0]}`} title="Admin" intro="Pick a screen from the menu." />
        {denied && isPermission(denied) && <Empty title="No access to that screen" body={`It needs “${PERMISSIONS[denied].label}”. Ask a superadmin to add it to your role.`} />}
      </>
    );
  }

  const days = RANGES.includes(Number(get("days"))) ? Number(get("days")) : 30;
  const s = await getSummary(rangeFromDays(days));
  const k = s.kpis;
  const dayLabel = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <>
      <PageHeader eyebrow={`Hello, ${admin.name.split(" ")[0]}`} title="Dashboard"
        intro="Cancelled orders are left out of sales. Visits are counted anonymously on our own server."
        actions={
          <div role="group" aria-label="Period" className="flex rounded-full border-2 border-ink bg-white p-[3px]">
            {RANGES.map(d => (
              <Link key={d} href={`?days=${d}`} aria-current={d === days ? "true" : undefined}
                className={`rounded-full px-4 py-2 text-[13px] font-extrabold uppercase ${d === days ? "bg-ink text-white" : "hover:bg-yellow"}`}>
                {d === 365 ? "1 year" : `${d} days`}
              </Link>
            ))}
          </div>
        } />

      {denied && isPermission(denied) && (
        <p role="alert" className="mb-6 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 font-bold">That screen needs “{PERMISSIONS[denied].label}”. Ask a superadmin for access.</p>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
        <Kpi label="Sales" value={shortInr(k.revenue)} note={change(k.revenue, k.previous.revenue)} tone="bg-yellow" />
        <Kpi label="Orders" value={n(k.orders)} note={change(k.orders, k.previous.orders)} />
        <Kpi label="Average order" value={shortInr(k.averageOrder)} note={`${n(k.pieces)} pieces ordered`} />
        <Kpi label="Visitors" value={n(k.visitors)} note={k.conversion === null ? "No visits yet" : `${(k.conversion * 100).toFixed(1)}% placed an order`} tone="bg-blue-tint" />
        <Kpi label="New customers" value={n(k.newCustomers)} note={`${n(k.buyers)} bought this period`} />
        <Kpi label="Sample kit requests" value={n(k.enquiries)} note={`${n(k.openEnquiries)} still new`} tone={k.openEnquiries ? "bg-pink-tint" : "bg-white"} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="pw-h4">Sales per day</h2>
          <p className="meta mt-1">Order totals including GST, India time. Hover a day for its figure.</p>
          <div className="mt-4"><ColumnChart title="Sales per day" color="var(--pw-pink)" format={shortInr}
            data={s.daily.map(d => ({ label: dayLabel(d.day), value: d.revenue, tip: `${dayLabel(d.day)}: ${inr(d.revenue)} from ${d.orders} order${d.orders === 1 ? "" : "s"}` }))} /></div>
        </Card>
        <Card>
          <h2 className="pw-h4">Visitors per day</h2>
          <p className="meta mt-1">Different browser sessions that opened the shop.</p>
          <div className="mt-4"><ColumnChart title="Visitors per day" color="var(--pw-blue)" format={v => n(Math.round(v))}
            data={s.daily.map(d => ({ label: dayLabel(d.day), value: d.visitors, tip: `${dayLabel(d.day)}: ${n(d.visitors)} visitors` }))} /></div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card>
          <h2 className="pw-h4">From visit to order</h2>
          <p className="meta mt-1 mb-5">Visitors who reached each step at least once.</p>
          <BarList color="var(--pw-orange)" format={n}
            rows={s.funnel.map((f, i) => ({ label: f.step, value: f.visitors, note: i && s.funnel[0].visitors ? `${Math.round((f.visitors / s.funnel[0].visitors) * 100)}%` : undefined }))} />
        </Card>
        <Card>
          <h2 className="pw-h4">Best-selling pouches</h2>
          <p className="meta mt-1 mb-5">By sales, with pieces ordered.</p>
          {s.topConfigs.length ? (
            <BarList color="var(--pw-pink)" format={shortInr} rows={s.topConfigs.slice(0, 6).map(t => ({
              label: `${productOf(t.product as ProductId)?.short ?? t.product} · ${finishOf(t.finish as FinishId)?.name ?? t.finish} · ${sizeOf(t.size as SizeId)?.name ?? t.size}`,
              value: t.revenue, note: `${n(t.pieces)} pcs`,
            }))} />
          ) : <p className="meta">No orders in this period yet.</p>}
        </Card>
        <Card>
          <h2 className="pw-h4">Orders by status</h2>
          <p className="meta mt-1 mb-5">Everything placed in this period, where it is now.</p>
          {s.byStatus.length ? (
            <ul className="grid gap-2">{s.byStatus.map(b => (
              <li key={b.status} className="flex items-center justify-between gap-3"><Status value={b.status} /><span className="font-extrabold tabular-nums">{n(b.orders)}</span></li>
            ))}</ul>
          ) : <p className="meta">No orders in this period yet.</p>}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card>
          <h2 className="pw-h4">Top pincodes</h2>
          <p className="meta mt-1 mb-5">Where orders are delivered.</p>
          {s.topPincodes.length ? <BarList color="var(--pw-blue)" format={n} rows={s.topPincodes.map(p => ({ label: p.pincode, value: p.orders, note: shortInr(p.revenue) }))} /> : <p className="meta">No orders in this period yet.</p>}
        </Card>
        <Card>
          <h2 className="pw-h4">Enquiries by type</h2>
          <p className="meta mt-1 mb-5">What people want to talk about.</p>
          {s.enquiryTopics.length ? <BarList color="var(--pw-orange)" format={n} rows={s.enquiryTopics.map(t => ({ label: t.topic, value: t.enquiries }))} /> : <p className="meta">No requests in this period.</p>}
        </Card>
        <Card>
          <h2 className="pw-h4">Devices and pages</h2>
          <p className="meta mt-1 mb-5">Visitors by device, then the most viewed pages.</p>
          {s.devices.length ? (
            <>
              <BarList color="var(--pw-blue)" format={n} rows={s.devices.map(d => ({ label: d.device, value: d.visitors }))} />
              <ul className="mt-5 grid gap-1 border-t-2 border-ink pt-4 text-[14px] font-semibold">
                {s.topPages.map(p => <li key={p.path} className="flex justify-between gap-3"><span className="truncate">{p.path}</span><span className="tabular-nums">{n(p.views)} views</span></li>)}
              </ul>
            </>
          ) : <p className="meta">No visits recorded yet.</p>}
        </Card>
      </div>
    </>
  );
}
