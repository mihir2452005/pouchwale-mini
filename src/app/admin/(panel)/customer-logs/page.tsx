import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Download, Search } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { listPeople, logParamsFor, type PersonRow } from "@/server/customer-logs";
import { listParamsFrom } from "@/server/queries";
import { customerNo } from "@/lib/customer-no";
import { LOG_GROUPS, LOG_PERIODS, logPeriod, periodStart, said } from "@/lib/customer-logs";
import { Empty, PageHeader, Pager, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Customer logs" };
const LIMIT = 25;
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** What a customer did, in a few words. */
const did = (r: PersonRow) => ([
  r.orders && [count(r.orders, "order"), "bg-yellow"], r.unpaid ? ["Payment failed", "bg-pink-tint"] : r.paid && ["Paid", "bg-blue-tint"],
  r.artwork && ["Artwork", "bg-white"], r.messages && [count(r.messages, "message"), "bg-white"], r.kits && [count(r.kits, "sample kit"), "bg-white"],
  r.otps > 0 && !r.used && !r.signIns && ["Did not finish the OTP", "bg-orange-tint"],
] as (false | 0 | [string, string])[]).filter(x => !!x);

export default async function CustomerLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("customers.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { q } = listParamsFrom(get), period = logPeriod(get("days"), q);
  const { rows, groups, did: group, counts, total } = await listPeople({ q, from: periodStart(period), did: get("did"), ...logParamsFor(admin), limit: LIMIT, offset });
  const href = (change: Record<string, string>) => { const p = new URLSearchParams(qs); for (const [k, v] of Object.entries(change)) if (v) p.set(k, v); else p.delete(k); return `?${p}`; };
  const box = (on: boolean) => `block min-w-0 rounded-2xl border-2 px-4 py-3.5 outline-ink hover:outline-2 ${on ? "border-ink bg-yellow" : "border-ink/20 bg-white"}`;
  const tile = (key: string, label: string, note: string, n: number) => (
    <Link key={key} href={href({ did: key })} scroll={false} aria-current={(group ?? "") === key ? "true" : undefined} className={box((group ?? "") === key)}>
      <span className="block text-[15px] font-bold">{label}</span>
      <span className="mt-1 block text-[30px] font-extrabold leading-[1.15] tabular-nums">{n.toLocaleString("en-IN")}</span>
      <span className="mt-1 block text-[14px] font-semibold text-fg2">{note}</span>
    </Link>
  );

  return (
    <>
      <PageHeader eyebrow="People" title="Customer logs" intro="Who did what on the shop. Click a box to see only those customers. Click a customer to see everything they did."
        actions={can(admin, "export.download") && <a href={`/api/v1/admin/export/logs?${qs}`} className="btn btn-yellow"><Download size={17} strokeWidth={2.4} aria-hidden /> Excel</a>} />

      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-4">
        <div role="group" aria-label="Period" className="flex flex-wrap rounded-[24px] border-2 border-ink bg-white p-1">
          {LOG_PERIODS.map(([d, label]) => (
            <Link key={d} href={href({ days: d })} scroll={false} aria-current={d === period ? "true" : undefined}
              className={`rounded-full px-4 py-1.5 text-[14px] font-bold ${d === period ? "bg-ink text-white" : "hover:bg-yellow"}`}>{label}</Link>
          ))}
        </div>
        <form role="search" className="flex min-w-[260px] flex-1 items-center gap-3">
          <label className="relative block flex-1">
            <span className="sr-only">Search</span>
            <Search size={17} strokeWidth={2.4} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg2" />
            <input name="q" defaultValue={q} placeholder="Name, mobile or order number" className="field !pl-11" />
          </label>
          <button className="btn btn-ink">Find</button>
        </form>
      </div>

      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {tile("", "All customers", "Did something in this period", counts.everybody)}
        {groups.map(g => tile(g, LOG_GROUPS[g].label, LOG_GROUPS[g].note, counts[g]))}
      </div>

      <h2 className="pw-h4 mb-3">{group ? LOG_GROUPS[group].label : "All customers"}</h2>
      {rows.length ? (
        <ul className="grid gap-3">
          {rows.map(r => {
            const inside = (
              <>
                <span className="min-w-0">
                  <span className="block break-words text-[17px] font-extrabold">{r.customerId ? r.name || "No name yet" : "Not a customer yet"}</span>
                  <span className="meta block">{[customerNo(r.customerNumber), r.mobile].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="min-w-0">
                  <span className="block text-[16px] font-bold"><span className="font-medium text-fg2">Last: </span>{said(r.kind, r.what)}</span>
                  <span className="meta block">{fmtDateTime(r.at)}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  {did(r).map(([text, tone]) => <span key={text} className={`whitespace-nowrap rounded-full border-2 border-ink px-2.5 py-0.5 text-[13px] font-extrabold ${tone}`}>{text}</span>)}
                </span>
                <ChevronRight size={22} strokeWidth={2.6} aria-hidden className="max-lg:hidden" />
              </>
            );
            return (
              <li key={r.mobile}>
                <Link href={`/admin/customer-logs/${r.customerId ?? r.key}`} className="grid items-center gap-x-6 gap-y-2 rounded-2xl border-2 border-ink bg-white px-4 py-3.5 hover:bg-yellow-tint lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]">{inside}</Link>
              </li>
            );
          })}
        </ul>
      ) : <Empty title="No customers here" body={period === "all" ? "Try another search or box." : "Try a longer period or another box."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
