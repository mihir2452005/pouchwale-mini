import type { Metadata } from "next";
import Link from "next/link";
import { Eye, IndianRupee, Package, UserPlus, type LucideIcon } from "lucide-react";
import { redirect } from "next/navigation";
import { getSummary, rangeFromDays } from "@/server/analytics";
import { requireAdminPage, can } from "@/server/auth";
import { liveWaitingCount } from "@/server/live";
import { lateOrdersCount } from "@/server/queries";
import { getStops } from "@/server/journey-admin";
import { STEP_LABEL, spent } from "@/lib/journey";
import { finishOf, productOf, sizeOf, type FinishId, type ProductId, type SizeId } from "@/lib/catalog";
import { PERMISSIONS, isPermission } from "@/server/permissions";
import { STAGES as PRODUCTION, stagePerm } from "@/lib/production";
import { ORDER_STATUSES, type OrderStatus } from "@/server/db/schema";
import { Card, Empty, PageHeader, readParams } from "@/components/admin/ui";
import { BarList, ColumnChart } from "@/components/admin/Charts";

export const metadata: Metadata = { title: "Dashboard" };

const RANGES = [7, 30, 90, 365];
const n = (v: number) => v.toLocaleString("en-IN");
/** The full amount in whole rupees, short only from a crore up. */
const money = (paise: number) => (paise >= 1e9 ? shortInr(paise) : `₹${n(Math.round(paise / 100))}`);
const shortInr = (paise: number) => {
  const r = paise / 100;
  return r >= 1e7 ? `₹${(r / 1e7).toFixed(1)}Cr` : r >= 1e5 ? `₹${(r / 1e5).toFixed(1)}L` : r >= 1e3 ? `₹${(r / 1e3).toFixed(1)}k` : `₹${Math.round(r)}`;
};

/** A quiet white box: thin line, no heavy shadow, so the numbers stand out. */
const BOX = "min-w-0 rounded-2xl border border-ink/20 bg-white text-ink";

/** One of the four main figures. */
function Kpi({ icon: Icon, tint, label, value, note, trend, href }: { icon: LucideIcon; tint: string; label: string; value: string; note: string; trend: string | null; href?: string }) {
  const body = (
    <>
      <span className={`grid size-11 shrink-0 place-items-center rounded-full max-sm:hidden ${tint}`}><Icon size={21} strokeWidth={2.3} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-[15px] font-bold">{label}
          {trend && <span className="text-[14px] font-extrabold" title="Compared with the same number of days before">{trend}</span>}</span>
        <span className="mt-0.5 block break-words text-[24px] font-extrabold leading-[1.15] tabular-nums sm:text-[28px]">{value}</span>
        <span className="mt-0.5 block text-[14px] font-semibold text-fg2">{note}</span>
      </span>
    </>
  );
  const box = `${BOX} flex items-center gap-3 px-4 py-3`;
  return href ? <Link href={href} className={`${box} hover:border-ink`}>{body}</Link> : <div className={box}>{body}</div>;
}

/** Sales over the period as plain bars; long periods are added up into about 30 bars. */
function SalesBars({ days, label }: { days: { day: string; revenue: number; orders: number }[]; label: (d: string) => string }) {
  const size = Math.ceil(days.length / 31);
  const bars = Array.from({ length: Math.ceil(days.length / size) }, (_, i) => {
    const part = days.slice(i * size, (i + 1) * size);
    return { from: part[0].day, to: part[part.length - 1].day, revenue: part.reduce((t, d) => t + d.revenue, 0), orders: part.reduce((t, d) => t + d.orders, 0) };
  });
  const best = bars.reduce((a, b) => (b.revenue > a.revenue ? b : a), bars[0]);
  if (!best?.revenue) return <p className="grid min-h-[120px] flex-1 place-items-center text-[15px] font-semibold">No sales in this period yet.</p>;
  const span = (b: (typeof bars)[number]) => (b.from === b.to ? label(b.from) : `${label(b.from)} to ${label(b.to)}`);
  return (
    <>
      <p className="mt-1 text-[14px] font-semibold text-fg2">Best: {money(best.revenue)} ({span(best)})</p>
      <div className="mt-3 flex min-h-[110px] flex-1 items-stretch gap-[3px] border-b-2 border-ink">
        {bars.map(b => (
          <div key={b.from} title={`${span(b)}: ${money(b.revenue)}, ${b.orders} order${b.orders === 1 ? "" : "s"}`} className="group flex min-w-0 flex-1 flex-col justify-end">
            <div className="rounded-t-[4px] bg-pink group-hover:bg-ink" style={{ height: `${(b.revenue / best.revenue) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="mt-2 flex justify-between text-[14px] font-semibold"><span>{label(days[0].day)}</span><span>Today</span></p>
    </>
  );
}

const STAGES: Record<OrderStatus, string> = {
  placed: "Placed", artwork_pending: "Artwork pending", artwork_approved: "Approved", in_production: "In production", quality_check: "Quality checked",
  dispatched: "Dispatched", delivered: "Delivered", cancelled: "Cancelled",
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage();
  const { get } = await readParams(searchParams);
  const denied = get("denied");

  // an artwork manager lands on their own screen
  if (!can(admin, "dashboard.view") && can(admin, ["artwork.manage", "artwork.design"]) && !denied) redirect("/admin/artwork");
  // and so does a PO manager
  if (!can(admin, "dashboard.view") && can(admin, "po.manage") && !denied) redirect("/admin/purchase-orders");
  const stage = PRODUCTION.find(s => can(admin, stagePerm(s)));
  if (!can(admin, "dashboard.view") && stage && !denied) redirect(`/admin/production/${stage}`);
  if (!can(admin, "dashboard.view") && can(admin, "invoices.view") && !denied) redirect("/admin/invoices");
  if (!can(admin, "dashboard.view")) {
    return (
      <>
        <PageHeader eyebrow={`Hello, ${admin.name.split(" ")[0]}`} title="Admin" intro="Pick a screen from the menu." />
        {denied && isPermission(denied) && <Empty title="No access to that screen" body={`It needs “${PERMISSIONS[denied].label}”. Ask a superadmin to add it to your role.`} />}
      </>
    );
  }

  const days = RANGES.includes(Number(get("days"))) ? Number(get("days")) : 30;
  const [s, late, toSend] = await Promise.all([
    getSummary(rangeFromDays(days)),
    can(admin, "orders.view") ? lateOrdersCount() : 0,
    can(admin, "live.publish") ? liveWaitingCount().catch(() => 0) : 0,
  ]);
  const more = get("more") === "1";
  const { from, to } = rangeFromDays(days), stops = more ? await getStops(from, to) : null;
  const k = s.kpis;
  const change = (now: number, before: number) => {
    const pct = before ? Math.round(((now - before) / before) * 100) : 0;
    return pct ? `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}%` : null;
  };
  const today = s.daily.at(-1);
  const since = s.daily[0]?.day;
  const seesOrders = can(admin, "orders.view"), seesLeads = can(admin, "leads.view"), seesCustomers = can(admin, "customers.view");
  const inStatus = (status: string) => { const b = s.byStatus.find(r => r.status === status); return b ? b.orders - b.unpaid : 0; };
  const unpaid = s.byStatus.filter(b => b.status !== "cancelled").reduce((t, b) => t + b.unpaid, 0);
  const pouchName = (t: { product: string; finish: string; size: string }) =>
    `${productOf(t.product as ProductId)?.short ?? t.product} · ${finishOf(t.finish as FinishId)?.name ?? t.finish} · ${sizeOf(t.size as SizeId)?.name ?? t.size}`;
  const best = s.topConfigs[0], pin = s.topPincodes[0];
  const ref = (d: number, m = more) => `?days=${d}${m ? "&more=1" : ""}`;
  const dayLabel = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <>
      {/* everything important fits one laptop screen; the last row grows to fill a taller one */}
      <div className="flex flex-col gap-3 lg:-my-3 lg:min-h-[calc(100dvh-40px)]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="pw-h3">Dashboard</h1>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href={ref(days, !more)} className="text-[15px] font-bold underline underline-offset-4">{more ? "Hide details" : "More details"}</Link>
          <div role="group" aria-label="Period" className="flex rounded-full border border-ink/30 bg-white p-1">
            {RANGES.map(d => (
              <Link key={d} href={ref(d)} aria-current={d === days ? "true" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-[14px] font-bold ${d === days ? "bg-ink text-white" : "hover:bg-yellow"}`}>
                {d === 365 ? "1 year" : `${d} days`}
              </Link>
            ))}
          </div>
        </div>
      </header>

      {denied && isPermission(denied) && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 font-bold">That screen needs “{PERMISSIONS[denied].label}”. Ask a superadmin for access.</p>
      )}

      {late > 0 && (
        <p role="status" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-2.5 text-[15px] font-bold">
          {n(late)} {late === 1 ? "order is" : "orders are"} late: past the promised date and not dispatched. <Link href="/admin/orders?status=late" className="underline underline-offset-4">See {late === 1 ? "it" : "them"}</Link></p>
      )}
      {toSend > 0 && (
        <p role="status" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-2.5 text-[15px] font-bold">
          {n(toSend)} {toSend === 1 ? "change is" : "changes are"} saved on v1 but not on the live website yet. <Link href="/admin/live" className="underline underline-offset-4">Check and send</Link></p>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi icon={IndianRupee} tint="bg-yellow" label="Sales" value={money(k.revenue)} note={`${money(today?.revenue ?? 0)} today`} trend={change(k.revenue, k.previous.revenue)} />
        <Kpi icon={Package} tint="bg-pink-tint" label="Orders" value={n(k.orders)} note={`${n(k.pieces)} pouches`} trend={change(k.orders, k.previous.orders)} href={seesOrders ? "/admin/orders" : undefined} />
        <Kpi icon={Eye} tint="bg-blue-tint" label="Visitors" value={n(k.visitors)} note={`${n(today?.visitors ?? 0)} today`} trend={change(k.visitors, k.previous.visitors)} />
        <Kpi icon={UserPlus} tint="bg-orange-tint" label="New customers" value={n(k.newCustomers)} note={`${n(k.buyers)} placed an order`} trend={change(k.newCustomers, k.previous.newCustomers)} href={seesCustomers ? "/admin/customers" : undefined} />
      </div>

      <section className={`${BOX} px-4 py-3`}>
        <h2 className="text-[16px] font-extrabold">Orders from the last {days === 365 ? "year" : `${days} days`}, by stage</h2>
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {ORDER_STATUSES.map(status => {
            const count = inStatus(status), todo = status === "artwork_pending" && count > 0;
            const cell = `flex h-full items-center justify-between gap-2 rounded-xl px-3 py-2 xl:flex-col-reverse xl:items-start xl:justify-end xl:gap-0.5 ${todo ? "bg-pink-tint" : "bg-[#F5F5F2]"}`;
            const body = <><span className="text-[14px] font-semibold leading-[1.25]">{STAGES[status]}</span><span className="text-[24px] font-extrabold leading-[1.15] tabular-nums">{n(count)}</span></>;
            return (
              <li key={status} className="min-w-0">
                {seesOrders ? <Link href={`/admin/orders?status=${status}${since ? `&from=${since}` : ""}`} className={`${cell} outline-ink hover:outline-2`}>{body}</Link> : <div className={cell}>{body}</div>}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid flex-1 gap-3 *:min-w-0 md:grid-cols-2 xl:grid-cols-[1.35fr_1fr_1.25fr]">
        <section className={`${BOX} flex flex-col px-4 py-3 md:max-xl:col-span-2`}>
          <h2 className="text-[16px] font-extrabold">Sales over time</h2>
          <SalesBars days={s.daily} label={dayLabel} />
        </section>

        <section className={`${BOX} px-4 py-3`}>
          <h2 className="text-[16px] font-extrabold">From visit to order</h2>
          <ul className="mt-3 grid gap-3">
            {s.funnel.map((f, i) => {
              const pct = k.visitors ? (f.visitors / k.visitors) * 100 : 0;
              return (
                <li key={f.step}>
                  <p className="flex justify-between gap-3 text-[15px] font-semibold"><span>{f.step}</span>
                    <span className="shrink-0 font-extrabold tabular-nums">{n(f.visitors)}{i > 0 && <span className="ml-1.5 font-semibold text-fg2">{pct.toFixed(pct && pct < 10 ? 1 : 0)}%</span>}</span></p>
                  <div className="mt-1.5 h-2 rounded-full bg-[#ECECE8]"><div className="h-full rounded-full bg-blue" style={{ width: `${Math.min(pct, 100)}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </section>

        <section className={`${BOX} px-4 py-3`}>
          <h2 className="text-[16px] font-extrabold">Other details</h2>
          <dl className="mt-1.5 divide-y divide-ink/10 text-[15px]">
            {([
              ["Average order", money(k.averageOrder)],
              ["Best-selling pouch", best ? pouchName(best) : "None yet"],
              ["Top pincode", pin ? `${pin.pincode} (${n(pin.orders)} order${pin.orders === 1 ? "" : "s"})` : "None yet"],
              ["Payment not finished", n(unpaid)],
              ["Enquiries to answer", `${n(k.openEnquiries)} of ${n(k.enquiries)}`],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 py-[7px]">
                <dt className="shrink-0 font-semibold">{label === "Enquiries to answer" && seesLeads ? <Link href="/admin/enquiries?status=new" className="underline underline-offset-4">{label}</Link> : label}</dt>
                <dd className="min-w-0 text-right font-extrabold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      </div>

      {more && (
      <div className="mt-10">
        <Card>
          <h3 className="pw-h4">Visitors per day</h3>
          <p className="meta mt-1">People who opened the live shop. One person counts once a day; search engines and your team on v1 are not counted.
            {s.countingSince && s.countingSince > s.range.from ? ` Counted since ${new Date(s.countingSince).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}.` : ""}</p>
          <div className="mt-4"><ColumnChart title="Visitors per day" color="var(--pw-blue)" format={v => n(Math.round(v))}
            data={s.daily.map(d => ({ label: dayLabel(d.day), value: d.visitors, tip: `${dayLabel(d.day)}: ${n(d.visitors)} visitors` }))} /></div>
        </Card>
      {stops && stops.visitors > 0 && (
        <Card className="mt-6">
          <h3 className="pw-h4">Where people stop</h3>
          <p className="meta mt-1 mb-5">The furthest step each visitor reached. They used the site for {spent(stops.averageMs)} on average.</p>
          <BarList color="var(--pw-blue)" format={n} total={stops.visitors} rows={stops.steps.map(x => ({ label: STEP_LABEL[x.step], value: x.visitors, note: `${Math.round((x.visitors / stops.visitors) * 100)}%` }))} />
        </Card>
      )}
      <div className="mt-6 grid gap-6 *:min-w-0 md:grid-cols-2">
        <Card>
          <h3 className="pw-h4">Best-selling pouches</h3>
          <p className="meta mt-1 mb-5">By sales, with pouches ordered.</p>
          {s.topConfigs.length ? (
            <BarList color="var(--pw-pink)" format={shortInr} rows={s.topConfigs.slice(0, 6).map(t => ({
              label: pouchName(t),
              value: t.revenue, note: `${n(t.pieces)} pouches`,
            }))} />
          ) : <p className="meta">No orders in this period yet.</p>}
        </Card>
        <Card>
          <h3 className="pw-h4">Top pincodes</h3>
          <p className="meta mt-1 mb-5">Where orders are delivered.</p>
          {s.topPincodes.length ? <BarList color="var(--pw-blue)" format={n} rows={s.topPincodes.map(p => ({ label: p.pincode, value: p.orders, note: shortInr(p.revenue) }))} /> : <p className="meta">No orders in this period yet.</p>}
        </Card>
        <Card>
          <h3 className="pw-h4">Enquiries by type</h3>
          <p className="meta mt-1 mb-5">What people want to talk about.</p>
          {s.enquiryTopics.length ? <BarList color="var(--pw-orange)" format={n} rows={s.enquiryTopics.map(t => ({ label: t.topic, value: t.enquiries }))} /> : <p className="meta">No requests in this period.</p>}
        </Card>
        <Card>
          <h3 className="pw-h4">Devices and pages</h3>
          <p className="meta mt-1 mb-5">Visitors by device, then the most viewed pages.</p>
          {s.devices.length ? (
            <>
              <BarList color="var(--pw-blue)" format={n} rows={s.devices.map(d => ({ label: d.device, value: d.visitors }))} />
              <ul className="mt-5 grid gap-1 border-t-2 border-ink pt-4 text-[14px] font-semibold">
                {s.topPages.map(p => <li key={p.path} className="flex justify-between gap-3"><span className="truncate">{p.path === "/" ? "Shop" : p.path === "/account" ? "Your orders" : p.path}</span><span className="tabular-nums">{n(p.views)} views</span></li>)}
              </ul>
            </>
          ) : <p className="meta">No visits recorded yet.</p>}
        </Card>
      </div>
      </div>
      )}
    </>
  );
}
