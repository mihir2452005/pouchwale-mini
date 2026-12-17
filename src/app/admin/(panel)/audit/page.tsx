import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { listAudit } from "@/server/admin-queries";
import { Empty, PageHeader, Pager, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Audit log" };
const LIMIT = 50;

const short = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = JSON.stringify(v);
  return s.length > 300 ? s.slice(0, 300) + "…" : s;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage("audit.view");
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
              <td className="text-[14px]">{r.target}</td>
              <td className="max-w-[420px] break-words text-[12px] text-fg2">
                {r.before != null && <span className="block"><b>Before:</b> {short(r.before)}</span>}
                {r.after != null && <span className="block"><b>After:</b> {short(r.after)}</span>}
              </td>
            </tr>
          ))}
        </Table>
      ) : <Empty title="Nothing logged yet" />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
