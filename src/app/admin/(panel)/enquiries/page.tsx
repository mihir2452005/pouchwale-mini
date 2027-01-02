import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { listLeads, listParamsFrom } from "@/server/queries";
import { LEAD_STATUSES } from "@/server/db/schema";
import { Empty, Filters, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";
import { kitEmails, kitEmailsOn } from "@/server/kit-payment";
import { inr, PAYMENT_WORD, paymentState } from "@/lib/catalog";
import { LeadEditor } from "@/components/admin/SmallEditors";

export const metadata: Metadata = { title: "Sample kits" };
const LIMIT = 25;

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("leads.view");
  const { get, qs, offset } = await readParams(searchParams);
  const { rows, total } = await listLeads({ ...listParamsFrom(get), limit: LIMIT, offset });
  const [emails, on] = await Promise.all([kitEmails(rows), kitEmailsOn()]);
  const exportHref = can(admin, "export.download") ? `/api/v1/admin/export/leads?${qs}` : undefined;
  const edit = can(admin, "leads.update"), sets = can(admin, "integrations.manage");

  return (
    <>
      <PageHeader eyebrow="People" title="Sample kits & enquiries" intro="Free sample kit requests from the shop, with where to post them. When shipping is paid online, send a kit only once it says Paid. When you post a kit, set it to Sent with its courier and AWB number: the customer gets them by email. Close a request once it is finished." />
      {(!on.team || !on.customer) && (
        <div role="status" className="mb-6 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px]">
          {!on.team && <p><strong>Your team gets no sample kit emails.</strong> Tick &ldquo;Sample kit&rdquo; for someone in {sets ? <Link className="link-line font-bold" href="/admin/team-emails">Team emails</Link> : "Team emails (by a superadmin)"}, and check that emails are switched on.</p>}
          {!on.customer && <p><strong>Customers get no sample kit email.</strong> Tick &ldquo;Sample kit request received&rdquo; in {sets ? <Link className="link-line font-bold" href="/admin/customer-emails">Customer emails</Link> : "Customer emails (by a superadmin)"}, and check that emails are switched on.</p>}
        </div>
      )}
      <Filters q={get("q")} status={get("status")} statuses={LEAD_STATUSES} from={get("from")} to={get("to")} placeholder="Name, phone, email, reference, address, product or AWB" exportHref={exportHref} />
      {rows.length ? (
        <Table head={["Request", "Person", "About", "Status", "Follow-up"]}>
          {rows.map(l => (
            <tr key={l.id}>
              <td className="whitespace-nowrap"><span className="font-extrabold">{l.ref}</span><span className="meta block">{fmtDateTime(l.createdAt)}</span></td>
              <td><span className="font-bold">{l.name}</span><a href={`tel:${l.phone}`} className="link-line block text-[14px]">{l.phone}</a>{l.phoneVerified && <span className="meta block">Mobile verified by OTP</span>}
                {l.customerId && can(admin, "customers.view") && <Link href={`/admin/customers/${l.customerId}`} className="meta link-line">Profile</Link>}</td>
              <td className="max-w-[340px]"><span className="font-bold">{l.topic}</span>
                {l.address && <span className="mt-1 block whitespace-pre-line text-[14px]">{l.address}{l.pincode ? ` · PIN ${l.pincode}` : ""}</span>}
                {l.product && <span className="mt-1 block text-[14px] text-fg2">Will pack: {l.product}</span>}
                {l.email && <a href={`mailto:${l.email}`} className="link-line mt-1 block break-all text-[14px]">{l.email}</a>}
                {l.message && <span className="mt-1 block whitespace-pre-line text-[14px] text-fg2">{l.message}</span>}</td>
              <td><Status value={l.status} />
                {l.amount && <span className="mt-2 block text-[14px]"><span className="font-bold">Shipping {inr(l.amount)}: {l.paymentStatus === "paid" ? PAYMENT_WORD[paymentState({ paid: true, amount: l.amount, refunded: l.refunded })] : l.paymentStatus === "pending" ? "Not paid yet" : "Not paid online"}</span>
                  {l.refunded > 0 && <span className="block">Refunded {inr(l.refunded)}</span>}
                  {l.razorpayPaymentId && <span className="meta block">{l.razorpayPaymentId}</span>}</span>}
                {emails.has(l.ref) && l.paymentStatus !== "pending" && <span className="mt-2 block text-[14px]">
                  <span className="block">Team email: {emails.get(l.ref)?.team ?? "not sent"}</span>
                  <span className="block">Customer email: {emails.get(l.ref)?.customer ?? "not sent"}</span></span>}
                {l.sentAt && l.courier && <span className="mt-2 block text-[14px]"><span className="block font-bold">Posted {fmtDateTime(l.sentAt)}</span>
                  <span className="block break-words">{l.courier}{l.awb ? ` · ${l.awb}` : ""}</span>
                  <span className="block">Kit sent email: {emails.get(l.ref)?.posted ?? "not sent"}</span></span>}</td>
              <td className="min-w-[240px]"><LeadEditor id={l.id} statuses={LEAD_STATUSES.filter(s => s !== "sent" || l.kind === "sampleKit")} canEdit={edit}
                initial={{ status: l.status, internalNotes: l.internalNotes, courier: l.courier ?? "", awb: l.awb ?? "" }} /></td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={qs.size ? "Nothing matches" : "No sample kit requests yet"} body={qs.size ? "Try fewer filters." : "Requests from the free sample kit form appear here straight away."} />}
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
