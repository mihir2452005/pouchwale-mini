import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/server/auth";
import { ARTWORK_PERMS } from "@/server/permissions";
import { ARTWORK_TABS, designsOf, listArtworkOrders, type ArtworkTab } from "@/server/artwork";
import { getPricingForAdmin } from "@/server/site";
import { approvalDeadline, fmtDate } from "@/lib/catalog";
import { Empty, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Artwork" };
const LIMIT = 25;
const TABS: Record<ArtworkTab, { label: string; empty: string }> = {
  check: { label: "To check", empty: "New artwork appears here as soon as a customer has uploaded all of it." },
  waiting: { label: "Waiting for customer", empty: "Paid orders without artwork, and orders you asked changes for, appear here." },
  approved: { label: "Approved", empty: "Artwork you approve appears here." },
};

export default async function ArtworkPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage(ARTWORK_PERMS);
  const { get, offset } = await readParams(searchParams);
  const tab = ARTWORK_TABS.find(t => t === get("tab")) ?? "check";
  const q = get("q")?.trim().slice(0, 100) || undefined;
  const [{ rows, counts }, { live: rules }] = await Promise.all([listArtworkOrders({ tab, q, limit: LIMIT, offset }), getPricingForAdmin()]);
  const base = (t: ArtworkTab) => { const p = new URLSearchParams({ tab: t }); if (q) p.set("q", q); return p; };

  return (
    <>
      <PageHeader eyebrow="Orders" title="Artwork" intro="Check what customers send, then approve it or ask for changes. Approving starts the dispatch days and updates the customer’s order status." />
      <form role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value={tab} />
        <label className="min-w-[220px] flex-1"><span className="field-label">Search</span><input name="q" defaultValue={q} className="field" placeholder="Order number or name" /></label>
        <button className="btn btn-ink">Apply</button>
      </form>
      <nav aria-label="Artwork stages" className="mb-5 flex flex-wrap gap-2 text-[14px] font-bold">
        {ARTWORK_TABS.map(t => (
          <Link key={t} href={`?${base(t)}`} aria-current={t === tab ? "page" : undefined}
            className={`rounded-full border-2 border-ink px-4 py-1.5 ${t === tab ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{TABS[t].label} ({counts[t]})</Link>
        ))}
      </nav>
      {rows.length ? (
        <Table head={["Order", "Customer", "Pouches", "Artwork", tab === "approved" ? "Dispatch by" : "Approve by", "Status"]}>
          {rows.map(o => {
            const designs = designsOf(o.items).length;
            return (
              <tr key={o.code} className="hover:bg-yellow-tint">
                <td><Link href={`/admin/artwork/${o.code}`} className="link-line whitespace-nowrap font-extrabold">{o.code}</Link><span className="meta block whitespace-nowrap">{fmtDateTime(o.placedAt)}</span></td>
                <td className="font-bold">{o.name}</td>
                <td className="min-w-[220px]">{o.items.map((it, i) => <span key={i} className="block">{it.description}</span>)}</td>
                <td>{o.sentAt ? <>{designs > 1 ? `${o.sent} of ${designs} variants sent` : "Sent"}<span className="meta block whitespace-nowrap">{fmtDateTime(o.sentAt)}</span></> : "Not sent yet"}</td>
                <td className="whitespace-nowrap">{tab === "approved" ? (o.dispatchDueAt ? fmtDate(o.dispatchDueAt) : "-") : fmtDate(approvalDeadline(o.placedAt, rules.approvalDays))}</td>
                <td>{o.status === "placed" ? <span className="text-[14px] font-bold">{o.feedback ? "Asked for changes" : "Waiting for artwork"}</span> : <Status value={o.status} />}</td>
              </tr>
            );
          })}
        </Table>
      ) : <Empty title={q ? "No orders match" : tab === "check" ? "Nothing to check" : "Nothing here yet"} body={q ? "Try another order number or name." : TABS[tab].empty} />}
      <Pager total={counts[tab]} limit={LIMIT} offset={offset} base={base(tab)} />
    </>
  );
}
