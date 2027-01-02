import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listParamsFrom, listPayments, PAID_FOR, paymentState } from "@/server/queries";
import { customerNo } from "@/lib/customer-no";
import { inr } from "@/lib/catalog";
import { Empty, Filters, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Payments" };
const LIMIT = 25;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("orders.view");
  const { get, qs, offset } = await readParams(searchParams);
  // money received first; "All" in the filter also lists payments that were started and not finished
  const status = get("status") ?? "paid";
  qs.set("status", status);
  const { rows, total, paidCount, paidSum } = await listPayments({ ...listParamsFrom(k => (k === "status" ? status : get(k))), limit: LIMIT, offset });
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/payments?${qs}` : undefined;
  const id = (v: string | null) => <span className="select-all whitespace-nowrap font-mono text-[13px]">{v ?? "-"}</span>;

  return (
    <>
      <PageHeader eyebrow="Reports" title="Payments"
        intro="Every Razorpay payment for orders, extra payments and sample kit shipping. Choose dates, then press Excel to download the same list. Refunds made in Razorpay are taken off the total (since 28 December 2026)." />
      <Filters q={get("q")} status={status} statuses={["paid", "refunded", "unpaid"]} from={get("from")} to={get("to")}
        placeholder="Name, customer ID, mobile, GST number or Razorpay ID" exportHref={exportHref} />
      <p className="stamp mb-5 inline-flex flex-wrap items-baseline gap-x-3 !bg-yellow-tint px-5 py-3">
        <span className="text-[13px] font-extrabold uppercase tracking-[0.04em]">Received</span>
        <span className="h-display text-[28px] leading-none tabular-nums">{inr(paidSum)}</span>
        <span className="meta">{paidCount.toLocaleString("en-IN")} {paidCount === 1 ? "payment" : "payments"} in this list</span>
      </p>
      {rows.length ? (
        <Table head={["Customer name", "Customer ID", "GST number", "Razorpay order ID", "Razorpay payment ID", "Amount", "Payment", "Paid for", "Date"]}>
          {rows.map(r => (
            <tr key={`${r.kind}-${r.ref}`} className="hover:bg-yellow-tint">
              <td>{r.customerId && can(admin, "customers.view")
                ? <Link href={`/admin/customers/${r.customerId}`} className="link-line font-extrabold">{r.name}</Link> : <span className="font-extrabold">{r.name}</span>}
                <span className="meta block">{r.mobile}</span></td>
              <td>{id(r.customerId && customerNo(r.customerId))}</td>
              <td>{id(r.gstin)}</td>
              <td>{id(r.razorpayOrderId)}</td>
              <td>{id(r.razorpayPaymentId)}</td>
              <td className="whitespace-nowrap font-extrabold tabular-nums">{inr(r.amount)}{r.refunded > 0 && <span className="meta block">Refunded {inr(r.refunded)}</span>}</td>
              <td><Status value={paymentState(r)} /></td>
              <td className="whitespace-nowrap">{PAID_FOR[r.kind]}
                {r.orderCode ? <Link href={`/admin/orders/${r.orderCode}`} className="link-line block text-[13px] font-bold">{r.orderCode}</Link> : <span className="meta block">{r.ref}</span>}</td>
              <td className="whitespace-nowrap">{fmtDateTime(r.at)}</td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={total ? "Nothing on this page" : "No payments found"} body="Try other dates, or choose All under Status." />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
