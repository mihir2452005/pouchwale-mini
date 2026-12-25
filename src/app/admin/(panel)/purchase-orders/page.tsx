import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/server/auth";
import { PO_TABS, listPoOrders, type PoTab } from "@/server/item-codes";
import { shortCodes } from "@/lib/item-code";
import { Empty, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Purchase orders" };
const LIMIT = 25;
const TABS: Record<PoTab, { label: string; empty: string }> = {
  todo: { label: "PO to make", empty: "New orders appear here as soon as they come in." },
  done: { label: "PO entered", empty: "Orders appear here once their PO number is entered." },
};
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(["po.manage", "orders.view"]);
  const { get, offset } = await readParams(searchParams);
  const tab = PO_TABS.find(t => t === get("tab")) ?? "todo";
  const q = get("q")?.trim().slice(0, 100) || undefined;
  const { rows, counts } = await listPoOrders({ tab, q, limit: LIMIT, offset });
  const base = (t: PoTab) => { const p = new URLSearchParams({ tab: t }); if (q) p.set("q", q); return p; };

  return (
    <>
      <PageHeader eyebrow="Orders" title="Purchase orders" intro="Make one PO for each order, then open the order here and enter the PO number." />
      <form role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value={tab} />
        <label className="min-w-[220px] flex-1"><span className="field-label">Search</span><input name="q" defaultValue={q} className="field" placeholder="Order number, item code, PO number or name" /></label>
        <button className="btn btn-ink">Apply</button>
      </form>
      <nav aria-label="PO stages" className="mb-5 flex flex-wrap gap-2 text-[14px] font-bold">
        {PO_TABS.map(t => (
          <Link key={t} href={`?${base(t)}`} aria-current={t === tab ? "page" : undefined}
            className={`rounded-full border-2 border-ink px-4 py-1.5 ${t === tab ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{TABS[t].label} ({counts[t]})</Link>
        ))}
      </nav>
      {rows.length ? (
        <Table head={["Order", "Customer", "Item codes", "Pouches", tab === "done" ? "PO" : "Placed", "Status"]}>
          {rows.map(o => (
            <tr key={o.code} className="hover:bg-yellow-tint">
              <td><Link href={`/admin/purchase-orders/${o.code}`} className="link-line whitespace-nowrap font-extrabold">{o.code}</Link></td>
              <td className="font-bold">{o.name}</td>
              <td className="min-w-[200px] font-bold">{shortCodes(o.designs.flatMap(d => d.code ?? [])).split(/(?<=,) /).map(c => <span key={c}><span className="whitespace-nowrap">{c || "-"}</span> </span>)}<span className="meta block font-normal">{o.designs.length} variant{o.designs.length === 1 ? "" : "s"}</span></td>
              <td className="tabular-nums">{o.pieces.toLocaleString("en-IN")}</td>
              <td className="whitespace-nowrap">{tab === "done" ? <><span className="font-extrabold">{o.poNumber}</span>{o.poDate && <span className="meta block">{fmtDay(o.poDate)}</span>}</> : fmtDateTime(o.placedAt)}</td>
              <td><Status value={o.status} /></td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={q ? "No orders match" : tab === "todo" ? "No PO to make" : "Nothing here yet"} body={q ? "Try another order number, item code or name." : TABS[tab].empty} />}
      <Pager total={counts[tab]} limit={LIMIT} offset={offset} base={base(tab)} />
    </>
  );
}
