import type { Metadata } from "next";
import Link from "next/link";
import { getSummary, rangeFromDays } from "@/server/analytics";
import { requireAdminPage, can } from "@/server/auth";
import { inr, finishOf, productOf, sizeOf, type FinishId, type ProductId, type SizeId } from "@/lib/catalog";
import { PERMISSIONS, isPermission } from "@/server/permissions";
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

type KpiProps = { label: string; value: string; note?: string; tone?: string; href?: string };

/** One figure: what it is, the number, and a line that explains it. With `href` the whole card opens that screen. */
function Kpi({ label, value, note, tone = "bg-white", href }: KpiProps) {
  const body = (
    <>
      <p className="text-[15px] font-extrabold leading-[1.3]">{label}</p>
      <p className="h-display mt-3 break-words text-[25px] !leading-none tabular-nums sm:text-[34px] md:text-[38px]">{value}</p>
      {note && <p className="mt-3 break-words text-[15px] font-semibold leading-[1.4]">{note}</p>}
    </>
  );
  const box = `block h-full min-w-0 rounded-[16px] border-2 border-ink p-4 text-ink sm:p-5 shadow-pw-md ${tone}`;
  return href
    ? <Link href={href} className={`${box} transition-transform duration-150 hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-pw-sm`}>{body}</Link>
    : <div className={box}>{body}</div>;
}

function KpiGroup({ title, items }: { title: string; items: KpiProps[] }) {
  return (
    <section className="mt-9 first-of-type:mt-0">
      <h2 className="pw-h4 mb-4">{title}</h2>
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">{items.map(i => <Kpi key={i.label} {...i} />)}</div>
    </section>
  );
}

const STATUS_CARDS: Record<OrderStatus, { label: string; note: string }> = {
  placed: { label: "Placed", note: "Waiting for artwork files" },
  artwork_pending: { label: "Artwork to check", note: "Waiting for your team" },
  artwork_approved: { label: "Artwork approved", note: "Ready for production" },
  in_production: { label: "In production", note: "Being made now" },
  dispatched: { label: "Dispatched", note: "On the way to the customer" },
  delivered: { label: "Delivered", note: "Completed" },
  cancelled: { label: "Cancelled", note: "Not counted in sales" },
};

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
  const change = (now: number, before: number) => {
    if (!before) return now ? `0 in the ${days} days before` : "None yet";
    const pct = Math.round(((now - before) / before) * 100);
    return pct === 0 ? `Same as the ${days} days before` : `${pct > 0 ? "▲ Up" : "▼ Down"} ${Math.abs(pct)}% on the ${days} days before`;
  };
  const share = (part: number, of: number) => (of ? `${((part / of) * 100).toFixed(part && part / of < 0.1 ? 1 : 0)}% of visitors` : "No visits yet");
  const today = s.daily.at(-1);
  const since = s.daily[0]?.day;
  const seesOrders = can(admin, "orders.view"), seesLeads = can(admin, "leads.view"), seesCustomers = can(admin, "customers.view");
  const inStatus = (status: string) => { const b = s.byStatus.find(r => r.status === status); return b ? b.orders - b.unpaid : 0; };
  const unpaid = s.byStatus.filter(b => b.status !== "cancelled").reduce((t, b) => t + b.unpaid, 0);
  const pouchName = (t: { product: string; finish: string; size: string }) =>
    `${productOf(t.product as ProductId)?.short ?? t.product} · ${finishOf(t.finish as FinishId)?.name ?? t.finish} · ${sizeOf(t.size as SizeId)?.name ?? t.size}`;
  const best = s.topConfigs[0], pin = s.topPincodes[0], topic = s.enquiryTopics.toSorted((a, b) => b.enquiries - a.enquiries)[0], device = s.devices[0], page = s.topPages[0];
  const [, designed, carted, ordered] = s.funnel.map(f => f.visitors);
  const dayLabel = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <>
      <PageHeader eyebrow={`Hello, ${admin.name.split(" ")[0]}`} title="Dashboard"
        intro="Cancelled orders are left out of sales. Visits are counted anonymously on our own site."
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

      <KpiGroup title="Sales" items={[
        { label: "Sales today", value: money(today?.revenue ?? 0), note: `${n(today?.orders ?? 0)} order${today?.orders === 1 ? "" : "s"} today`, tone: "bg-yellow" },
        { label: `Sales in ${days} days`, value: money(k.revenue), note: change(k.revenue, k.previous.revenue), tone: "bg-yellow" },
        { label: "Average order", value: money(k.averageOrder), note: "Including GST" },
        { label: "Pieces ordered", value: n(k.pieces), note: `In ${n(k.orders)} order${k.orders === 1 ? "" : "s"}` },
      ]} />

      <KpiGroup title="Orders" items={[
        { label: "Orders", value: n(k.orders), note: change(k.orders, k.previous.orders), tone: "bg-yellow", href: seesOrders ? "/admin/orders" : undefined },
        ...ORDER_STATUSES.map(status => ({
          ...STATUS_CARDS[status], value: n(inStatus(status)),
          tone: status === "artwork_pending" && inStatus(status) ? "bg-pink-tint" : undefined,
          href: seesOrders ? `/admin/orders?status=${status}${since ? `&from=${since}` : ""}` : undefined,
        })),
      ]} />

      <KpiGroup title="Visitors" items={[
        { label: "Visitors", value: n(k.visitors), note: change(k.visitors, k.previous.visitors), tone: "bg-blue-tint" },
        { label: "Changed the design", value: n(designed), note: share(designed, k.visitors) },
        { label: "Had items in the cart", value: n(carted), note: share(carted, k.visitors) },
        { label: "Placed an order", value: n(ordered), note: share(ordered, k.visitors) },
        { label: "Most used device", value: device ? device.device[0].toUpperCase() + device.device.slice(1) : "—", note: device ? `${n(device.visitors)} visitors` : "No visits yet" },
        { label: "Most viewed page", value: page ? `${n(page.views)} views` : "—", note: page ? (page.path === "/" ? "Home page" : page.path) : "No visits yet" },
      ]} />

      <KpiGroup title="Customers and products" items={[
        { label: "New customers", value: n(k.newCustomers), note: change(k.newCustomers, k.previous.newCustomers), href: seesCustomers ? "/admin/customers" : undefined },
        { label: "Customers who bought", value: n(k.buyers), note: "Placed at least one order" },
        { label: "Sample kits and enquiries", value: n(k.enquiries), note: change(k.enquiries, k.previous.enquiries), href: seesLeads ? "/admin/enquiries" : undefined },
        { label: "Enquiries not answered", value: n(k.openEnquiries), note: k.openEnquiries ? "Still marked new" : "All answered", tone: k.openEnquiries ? "bg-pink-tint" : undefined, href: seesLeads ? "/admin/enquiries?status=new" : undefined },
        { label: "Best-selling pouch", value: best ? money(best.revenue) : "—", note: best ? `${pouchName(best)}, ${n(best.pieces)} pcs` : "No orders yet" },
        { label: "Top pincode", value: pin ? pin.pincode : "—", note: pin ? `${n(pin.orders)} order${pin.orders === 1 ? "" : "s"}, ${money(pin.revenue)}` : "No orders yet" },
        { label: "Payment not finished", value: n(unpaid), note: "Started at checkout, not paid" },
        { label: "Most asked about", value: topic ? n(topic.enquiries) : "—", note: topic ? topic.topic : "No requests yet" },
      ]} />

      <h2 className="pw-h4 mt-9">Day by day</h2>
      <div className="mt-4 grid gap-6 *:min-w-0 2xl:grid-cols-2">
        <Card>
          <h3 className="pw-h4">Sales per day</h3>
          <p className="meta mt-1">Order totals including GST, India time. Hover a day for its figure.</p>
          <div className="mt-4"><ColumnChart title="Sales per day" color="var(--pw-pink)" format={shortInr}
            data={s.daily.map(d => ({ label: dayLabel(d.day), value: d.revenue, tip: `${dayLabel(d.day)}: ${inr(d.revenue)} from ${d.orders} order${d.orders === 1 ? "" : "s"}` }))} /></div>
        </Card>
        <Card>
          <h3 className="pw-h4">Visitors per day</h3>
          <p className="meta mt-1">Different browser sessions that opened the shop.</p>
          <div className="mt-4"><ColumnChart title="Visitors per day" color="var(--pw-blue)" format={v => n(Math.round(v))}
            data={s.daily.map(d => ({ label: dayLabel(d.day), value: d.visitors, tip: `${dayLabel(d.day)}: ${n(d.visitors)} visitors` }))} /></div>
        </Card>
      </div>

      <details className="mt-9">
        <summary className="btn btn-yellow">Show the full lists</summary>
      <div className="mt-6 grid gap-6 *:min-w-0 xl:grid-cols-3">
        <Card>
          <h3 className="pw-h4">From visit to order</h3>
          <p className="meta mt-1 mb-5">Visitors who reached each step at least once.</p>
          <BarList color="var(--pw-orange)" format={n}
            rows={s.funnel.map((f, i) => ({ label: f.step, value: f.visitors, note: i && s.funnel[0].visitors ? `${Math.round((f.visitors / s.funnel[0].visitors) * 100)}%` : undefined }))} />
        </Card>
        <Card>
          <h3 className="pw-h4">Best-selling pouches</h3>
          <p className="meta mt-1 mb-5">By sales, with pieces ordered.</p>
          {s.topConfigs.length ? (
            <BarList color="var(--pw-pink)" format={shortInr} rows={s.topConfigs.slice(0, 6).map(t => ({
              label: pouchName(t),
              value: t.revenue, note: `${n(t.pieces)} pcs`,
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
                {s.topPages.map(p => <li key={p.path} className="flex justify-between gap-3"><span className="truncate">{p.path}</span><span className="tabular-nums">{n(p.views)} views</span></li>)}
              </ul>
            </>
          ) : <p className="meta">No visits recorded yet.</p>}
        </Card>
      </div>
      </details>
    </>
  );
}
