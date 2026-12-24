import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listCustomers, listParamsFrom } from "@/server/queries";
import { customerNo } from "@/lib/customer-no";
import { inr } from "@/lib/catalog";
import { Empty, Filters, PageHeader, Pager, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Customers" };
const LIMIT = 25;
const SORTS = [["recent", "Latest activity"], ["spent", "Most spent"], ["orders", "Most orders"]] as const;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("customers.view");
  const { get, qs, offset } = await readParams(searchParams);
  const sort = (SORTS.find(s => s[0] === get("sort"))?.[0]) ?? "recent";
  const { rows, total } = await listCustomers({ ...listParamsFrom(get), sort, limit: LIMIT, offset });
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/customers?${qs}` : undefined;
  const sortHref = (s: string) => { const p = new URLSearchParams(qs); p.set("sort", s); p.delete("offset"); return `?${p}`; };

  return (
    <>
      <PageHeader eyebrow="People" title="Customers"
        intro="Everyone who ordered or asked for a free sample kit, matched by mobile number. Download the list as Excel with the current filters." />
      <Filters q={get("q")} status={get("status")} statuses={["ordered", "enquiry_only"]} from={get("from")} to={get("to")}
        placeholder="Name, customer ID, mobile or email" exportHref={exportHref} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[14px] font-bold">
        <span>Sort:</span>
        {SORTS.map(([id, label]) => (
          <Link key={id} href={sortHref(id)} aria-current={sort === id ? "true" : undefined}
            className={`rounded-full border-2 border-ink px-3 py-1 ${sort === id ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{label}</Link>
        ))}
      </div>
      {rows.length ? (
        <Table head={["Customer", "Mobile", "Orders", "Spent", "Kit requests", "Signed in", "OTPs sent", "Last activity"]}>
          {rows.map(r => (
            <tr key={r.customer.id} className="hover:bg-yellow-tint">
              <td><Link href={`/admin/customers/${r.customer.id}`} className="link-line font-extrabold">{r.customer.name || "No name yet"}</Link>
                <span className="meta block">{customerNo(r.customer.id)}</span>
                {r.customer.email && <span className="meta block">{r.customer.email}</span>}</td>
              <td className="whitespace-nowrap">{r.customer.mobile}</td>
              <td className="tabular-nums">{r.orders}</td>
              <td className="whitespace-nowrap font-extrabold tabular-nums">{inr(r.spent)}</td>
              <td className="tabular-nums">{r.enquiries}</td>
              <td className="tabular-nums">{r.signIns}</td>
              <td className="tabular-nums">{r.otpsSent}</td>
              <td className="whitespace-nowrap">{fmtDateTime(r.customer.lastActivityAt)}</td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={qs.size ? "No customers match" : "No customers yet"} body={qs.size ? "Try fewer filters." : "Customers appear as soon as someone orders or asks for a sample kit."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
