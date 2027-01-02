import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listCustomers, listParamsFrom } from "@/server/queries";
import { customerNo } from "@/lib/customer-no";
import { inr } from "@/lib/catalog";
import { MAIN_STEPS, SEEN_LABEL, STEP_LABEL, seenState, spent } from "@/lib/journey";
import { journeySettings } from "@/server/journey";
import { SeenPill } from "@/components/admin/CustomerJourney";
import { JourneySwitch } from "@/components/admin/JourneySwitch";
import { Empty, Filters, PageHeader, Pager, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Customers" };
const LIMIT = 25;
const SORTS = [["recent", "Last seen"], ["spent", "Most spent"], ["orders", "Most orders"]] as const;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("customers.view");
  const { get, qs, offset } = await readParams(searchParams);
  const sort = (SORTS.find(s => s[0] === get("sort"))?.[0]) ?? "recent";
  const [{ rows, total }, journey] = await Promise.all([listCustomers({ ...listParamsFrom(get), sort, limit: LIMIT, offset }), journeySettings()]);
  const now = new Date();
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/customers?${qs}` : undefined;
  const sortHref = (s: string) => { const p = new URLSearchParams(qs); p.set("sort", s); p.delete("offset"); return `?${p}`; };

  return (
    <>
      <PageHeader eyebrow="People" title="Customers"
        intro="Everyone who ordered, asked for a free sample kit or verified their mobile number. See which step each one stopped at. Download the list as Excel with the current filters." />
      <Filters q={get("q")} status={get("status")} statuses={["ordered", "enquiry_only"]} from={get("from")} to={get("to")}
        placeholder="Name, customer ID, mobile or email" exportHref={exportHref}
        more={[
          { name: "step", label: "Stopped at", value: get("step"), options: MAIN_STEPS.map(s => [s, STEP_LABEL[s]]) },
          { name: "seen", label: "Active", value: get("seen"), options: Object.entries(SEEN_LABEL) },
        ]} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[14px] font-bold">
        <span>Sort:</span>
        {SORTS.map(([id, label]) => (
          <Link key={id} href={sortHref(id)} aria-current={sort === id ? "true" : undefined}
            className={`rounded-full border-2 border-ink px-3 py-1 ${sort === id ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{label}</Link>
        ))}
      </div>
      {rows.length ? (
        <Table head={["Customer", "Mobile", "Stopped at", "Last seen", "Time on site", "Orders", "Spent", "Kit requests", "Signed in", "OTPs sent"]}>
          {rows.map(r => (
            <tr key={r.customer.id} className="hover:bg-yellow-tint">
              <td><Link href={`/admin/customers/${r.customer.id}`} className="link-line font-extrabold">{r.customer.name || "No name yet"}</Link>
                <span className="meta block">{customerNo(r.customer.number)}</span>
                {r.customer.email && <span className="meta block">{r.customer.email}</span>}</td>
              <td className="whitespace-nowrap">{r.customer.mobile}</td>
              <td className="font-bold">{r.at ? STEP_LABEL[r.at] : "-"}</td>
              <td className="whitespace-nowrap"><SeenPill seen={seenState(r.onSite ? new Date(r.onSite) : null, new Date(r.lastSeen), now, journey.days)} /><span className="meta mt-1 block">{fmtDateTime(r.lastSeen)}</span></td>
              <td className="whitespace-nowrap tabular-nums">{r.siteMs ? spent(r.siteMs) : "-"}</td>
              <td className="tabular-nums">{r.orders}</td>
              <td className="whitespace-nowrap font-extrabold tabular-nums">{inr(r.spent)}</td>
              <td className="tabular-nums">{r.enquiries}</td>
              <td className="tabular-nums">{r.signIns}</td>
              <td className="tabular-nums">{r.otpsSent}</td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={qs.size ? "No customers match" : "No customers yet"} body={qs.size ? "Try fewer filters." : "Customers appear as soon as someone orders or asks for a sample kit."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
      <JourneySwitch initial={journey} canEdit={can(admin, "customers.update")} />
    </>
  );
}
