import type { Metadata } from "next";
import { can, requireAdminPage, type Admin } from "@/server/auth";
import type { Permission } from "@/server/permissions";
import { listAudit } from "@/server/admin-queries";
import { Empty, PageHeader, Pager, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Audit log" };
const LIMIT = 50;

const short = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = JSON.stringify(v);
  return s.length > 300 ? s.slice(0, 300) + "…" : s;
};

/** Customer and order details in a log row are shown only to admins who may see them anyway. */
const NEEDS: [string, Permission][] = [["customer.", "customers.view"], ["order.", "orders.view"], ["lead.", "leads.view"], ["payment", "orders.view"],
  ["artwork.", "orders.view"], ["production.done", "orders.view"], ["production.undo", "orders.view"], ["po.", "orders.view"], ["invoice.", "invoices.view"], ["export.", "customers.view"], ["otp.", "customers.view"]];
const allowed = (admin: Admin, action: string) => NEEDS.every(([prefix, perm]) => !action.startsWith(prefix) || can(admin, perm));

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("audit.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { rows, total } = await listAudit({ q: get("q")?.trim().slice(0, 100) || undefined, limit: LIMIT, offset });
  return (
    <>
      <PageHeader eyebrow="Admin" title="Audit log" intro="Every change made in the admin panel: who, what and when, with the value before and after." />
      <form role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <label className="min-w-[240px] flex-1"><span className="field-label">Search</span><input name="q" defaultValue={get("q")} className="field" placeholder="Action, target or admin email" /></label>
        <button className="btn btn-ink">Apply</button>
      </form>
      {rows.length ? (
        <Table head={["When", "Who", "Action", "Target", "Change"]}>
          {rows.map(r => (
            <tr key={r.id}>
              <td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</td>
              <td className="text-[14px]">{r.actorEmail ?? "System"}</td>
              <td><code className="text-[13px] font-bold">{r.action}</code></td>
              {allowed(admin, r.action) ? (<>
                <td className="text-[14px]">{r.target}</td>
                <td className="max-w-[420px] break-words text-[12px] text-fg2">
                  {r.before != null && <span className="block"><b>Before:</b> {short(r.before)}</span>}
                  {r.after != null && <span className="block"><b>After:</b> {short(r.after)}</span>}
                </td>
              </>) : (<>
                <td className="text-[14px] text-fg2">Hidden</td>
                <td className="text-[12px] text-fg2">Your role can&apos;t see customer or order details.</td>
              </>)}
            </tr>
          ))}
        </Table>
      ) : <Empty title="Nothing logged yet" />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
