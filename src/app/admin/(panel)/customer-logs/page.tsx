import type { Metadata } from "next";
import { requireAdminPage, can } from "@/server/auth";
import { listCustomerLogs, logParamsFor } from "@/server/customer-logs";
import { listParamsFrom } from "@/server/queries";
import { journeySettings } from "@/server/journey";
import { LOG_KINDS } from "@/lib/customer-logs";
import { CustomerLogTable } from "@/components/admin/CustomerLogTable";
import { Empty, Filters, PageHeader, Pager, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Customer logs" };
const LIMIT = 50;

export default async function CustomerLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("customers.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { q, from, to } = listParamsFrom(get);
  const [{ rows, total }, journey] = await Promise.all([listCustomerLogs({ q, from, to, kind: get("kind"), ...logParamsFor(admin), limit: LIMIT, offset }), journeySettings()]);
  return (
    <>
      <PageHeader eyebrow="People" title="Customer logs"
        intro="Everything customers did, and every message sent to them, newest first. Download the list as Excel with the current filters." />
      <Filters q={get("q")} from={get("from")} to={get("to")} placeholder="Name, mobile, customer ID or order number"
        exportHref={can(admin, "export.download") ? `/api/v1/admin/export/logs?${qs}` : undefined}
        more={[{ name: "kind", label: "Type", value: get("kind"), options: Object.entries(LOG_KINDS) }]} />
      {!journey.on && <p className="mb-4 text-[15px] font-bold">Steps on the site are not being recorded. Switch them on at the bottom of Admin → Customers.</p>}
      {rows.length
        ? <CustomerLogTable rows={rows} seesOrders={can(admin, "orders.view")} />
        : <Empty title={qs.size ? "Nothing matches" : "No logs yet"} body={qs.size ? "Try fewer filters." : "Entries appear as soon as a customer asks for an OTP, orders or asks for a sample kit."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
      <p className="meta mt-4">OTPs, sign-ins and steps on the site are kept for 400 days. The OTP code itself is never saved.</p>
    </>
  );
}
