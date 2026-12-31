import type { Metadata } from "next";
import { can, requireAdminPage, type Admin } from "@/server/auth";
import type { Permission } from "@/server/permissions";
import { listAudit } from "@/server/admin-queries";
import { listParamsFrom } from "@/server/queries";
import { flat, isGroup, same } from "@/lib/merge";
import { Empty, Filters, PageHeader, Pager, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Audit log" };
const LIMIT = 50;

const words = (v: unknown) => (v === undefined || v === null || v === "" ? "(empty)" : typeof v === "string" ? v : JSON.stringify(v));

/** Both known: one line per field that changed. Otherwise everything that was written down. */
function Change({ before, after }: { before: unknown; after: unknown }) {
  const [old, now] = [before, after].map(v => (v === null || v === undefined ? null : isGroup(v) ? flat(v) : { "": v }));
  if (!old && !now) return null;
  const keys = [...new Set([...Object.keys(old ?? {}), ...Object.keys(now ?? {})])].filter(k => !old || !now || !same(old[k], now[k]));
  if (!keys.length) return <>{old && now ? "Saved, nothing changed." : null}</>;
  // a field written down on one side only was not emptied or added: it is shown as it is
  const lines = keys.map(k => [k, !old || !(k in old) ? words(now![k]) : !now || !(k in now) ? `was ${words(old[k])}` : `${words(old[k])} → ${words(now[k])}`]);
  const all = lines.map(([k, text]) => <span key={k} className="block whitespace-pre-wrap">{k && <b>{k}: </b>}{text}</span>);
  const text = lines.map(([k, t]) => (k ? `${k}: ${t}` : t)).join(", ");
  if (text.length <= 300) return <>{all}</>;
  return <details><summary className="cursor-pointer">{text.slice(0, 200)}… <b className="underline">See all</b></summary><div className="mt-2 grid gap-2">{all}</div></details>;
}

/** Customer and order details in a log row are shown only to admins who may see them anyway. */
const NEEDS: [string, Permission][] = [["customer.", "customers.view"], ["order.", "orders.view"], ["lead.", "leads.view"], ["payment", "orders.view"],
  ["artwork.", "orders.view"], ["production.done", "orders.view"], ["production.undo", "orders.view"], ["po.", "orders.view"], ["invoice.", "invoices.view"], ["export.", "customers.view"], ["otp.", "customers.view"]];
const allowed = (admin: Admin, action: string) => NEEDS.every(([prefix, perm]) => !action.startsWith(prefix) || can(admin, perm));

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("audit.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { q, from, to } = listParamsFrom(get);
  const { rows, total } = await listAudit({ q, from, to, limit: LIMIT, offset });
  return (
    <>
      <PageHeader eyebrow="Admin" title="Audit log" intro="Every change made in the admin panel: who, what and when, with the value before and after." />
      <Filters q={get("q")} from={get("from")} to={get("to")} placeholder="Action, target or admin email" />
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
                  <Change before={r.before} after={r.after} />
                </td>
              </>) : (<>
                <td className="text-[14px] text-fg2">Hidden</td>
                <td className="text-[12px] text-fg2">Your role can&apos;t see customer or order details.</td>
              </>)}
            </tr>
          ))}
        </Table>
      ) : <Empty title={q || from || to ? "Nothing found" : "Nothing logged yet"} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
