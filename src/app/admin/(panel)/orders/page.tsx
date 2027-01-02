import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listOrders, listParamsFrom } from "@/server/queries";
import { ORDER_STATUSES } from "@/server/db/schema";
import { inr, PAYMENT_WORD, paymentState } from "@/lib/catalog";
import { rankOf } from "@/lib/pipeline";
import { Empty, Filters, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Orders" };
const LIMIT = 25;
const hasPassed = (d: Date) => Date.now() > d.getTime();

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("orders.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { rows, total } = await listOrders({ ...listParamsFrom(get), limit: LIMIT, offset });
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/orders?${qs}` : undefined;

  return (
    <>
      <PageHeader eyebrow="Sales" title="Orders" intro="Every order placed on the shop. An order moves by itself as the customer approves the design and the production stages are marked done. Open one to add the courier and AWB, or keep notes." />
      <Filters q={get("q")} status={get("status")} statuses={["late", ...ORDER_STATUSES]} from={get("from")} to={get("to")}
        placeholder="Order number, item code, PO, name, mobile, email or pincode" exportHref={exportHref} />
      {rows.length ? (
        <Table head={["Order", "Placed", "Customer", "Pouches", "Total", "Payment", "Status"]}>
          {rows.map(o => (
            <tr key={o.id} className="hover:bg-yellow-tint">
              <td><Link href={`/admin/orders/${o.code}`} className="link-line font-extrabold">{o.code}</Link></td>
              <td className="whitespace-nowrap">{fmtDateTime(o.placedAt)}</td>
              <td><span className="font-bold">{o.contactName}</span><span className="meta block">{o.mobile} · {o.pincode}</span></td>
              <td>{o.itemCount} item{o.itemCount === 1 ? "" : "s"}<span className="meta block">{o.pieces.toLocaleString("en-IN")} pouches</span></td>
              <td className="whitespace-nowrap font-extrabold tabular-nums">{inr(o.total)}</td>
              <td className="whitespace-nowrap text-[14px] font-bold">{o.paymentStatus === "demo_unpaid" ? "demo" : o.paymentStatus === "paid" ? PAYMENT_WORD[paymentState({ paid: true, amount: o.total, refunded: o.refunded })].toLowerCase() : o.paymentStatus}</td>
              <td><Status value={o.status} />
                {rankOf(o.status) >= 1 && rankOf(o.status) <= 3 && <span className="mt-1 block text-[13px] font-extrabold">{[o.timerStoppedAt ? "Timer stopped" : o.dispatchDueAt && hasPassed(o.dispatchDueAt) && "Late", !o.timerStoppedAt && o.autoHeldAt && "On hold"].filter(Boolean).join(", ")}</span>}</td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={qs.size ? "No orders match" : "No orders yet"} body={qs.size ? "Try fewer filters." : "Orders placed on the shop appear here straight away."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
