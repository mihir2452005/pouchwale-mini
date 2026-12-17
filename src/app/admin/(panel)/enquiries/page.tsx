import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listLeads, listParamsFrom } from "@/server/queries";
import { LEAD_STATUSES } from "@/server/db/schema";
import { Empty, Filters, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";
import { LeadEditor } from "@/components/admin/SmallEditors";

export const metadata: Metadata = { title: "Call-backs" };
const LIMIT = 25;

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("leads.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { rows, total } = await listLeads({ ...listParamsFrom(get), limit: LIMIT, offset });
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/leads?${qs}` : undefined;
  const edit = can(admin, "leads.update");

  return (
    <>
      <PageHeader eyebrow="People" title="Call-backs" intro="Requests from the “Rather we call you?” form. Mark each one contacted or closed once someone has rung back." />
      <Filters q={get("q")} status={get("status")} statuses={LEAD_STATUSES} from={get("from")} to={get("to")} placeholder="Name, phone, reference or message" exportHref={exportHref} />
      {rows.length ? (
        <Table head={["Request", "Person", "About", "Status", "Follow-up"]}>
          {rows.map(l => (
            <tr key={l.id}>
              <td className="whitespace-nowrap"><span className="font-extrabold">{l.ref}</span><span className="meta block">{fmtDateTime(l.createdAt)}</span></td>
              <td><span className="font-bold">{l.name}</span><a href={`tel:${l.phone}`} className="link-line block text-[14px]">{l.phone}</a>
                {l.customerId && can(admin, "customers.view") && <Link href={`/admin/customers/${l.customerId}`} className="meta link-line">Profile</Link>}</td>
              <td className="max-w-[320px]"><span className="font-bold">{l.topic}</span>{l.message && <span className="mt-1 block whitespace-pre-line text-[14px] text-fg2">{l.message}</span>}</td>
              <td><Status value={l.status} /></td>
              <td className="min-w-[240px]"><LeadEditor id={l.id} statuses={LEAD_STATUSES} canEdit={edit} initial={{ status: l.status, internalNotes: l.internalNotes ?? "" }} /></td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={qs.size ? "No call-backs match" : "No call-back requests yet"} body={qs.size ? "Try fewer filters." : "Requests from the contact form appear here straight away."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
