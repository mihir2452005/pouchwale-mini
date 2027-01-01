import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, FileText } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { invoiceView } from "@/server/invoices";
import { EWAY_ABOVE, KIND_LABEL, needsIrn, rupees, stateName, type Party } from "@/lib/invoice";
import { CreditForm, EwayForm, IrnForm, OwnInvoice, RegisterNow, SendAgain } from "@/components/admin/InvoiceActions";
import { InvoiceEditor } from "@/components/admin/InvoiceEditor";
import { InvoiceLines } from "@/components/admin/InvoiceLines";
import { Card, PageHeader, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Invoice" };

const Who = ({ title, p, gstin }: { title: string; p: Party; gstin?: string }) => (
  <div><h2 className="field-label">{title}</h2><p className="font-extrabold">{p.name}</p><p className="whitespace-pre-line">{p.address}</p><p>{p.city} {p.pincode}</p><p>{stateName(p.state)} ({p.state})</p>{gstin !== undefined && <p className="mt-1 font-bold">GSTIN {gstin || "not registered"}</p>}</div>
);

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminPage("invoices.view");
  const x = await invoiceView((await params).id);
  if (!x) notFound();
  const { row, order, draft } = x, f = row.final, approver = can(admin, "invoices.approve"), waits = needsIrn(row);
  const pdf = `/api/v1/admin/invoices/${row.id}`;
  const cancelled = order.status === "cancelled";
  // what the accountant should know before pressing Approve; the first ones stop it
  const stops = [
    ...(x.missing.length ? [`Fill in at Invoice setup: ${x.missing.join(", ")}.`] : []), ...x.problems,
    ...(x.stale ? ["The order changed after this draft was made. Press “Read the order again”."] : []),
    ...(draft && cancelled ? ["This order is cancelled, so it needs no invoice."] : []),
    ...(row.status === "sent_back" ? [`Sent back to the team: ${row.backNote}`] : []),
  ];
  const notes = draft ? [
    ...(!order.email ? [`There is no email address on this order. After ${x.own ? "uploading" : "approving"}, download the PDF and send it to the customer another way.`] : []),
    ...(draft.buyer.gstin && draft.buyer.name === order.contactName ? ["The customer gave a GSTIN. Check that the name below is the business name on their GST certificate, not only the contact person."] : []),
    ...(draft.buyer.gstin && draft.buyer.state && draft.placeOfSupply && draft.buyer.state !== draft.placeOfSupply ? [`The customer is registered in ${stateName(draft.buyer.state)}, but the goods go to ${stateName(draft.placeOfSupply)}. Check the place of supply.`] : []),
    ...(x.unfinished ? ["Not every variant is done in Pouching any more."] : []),
    ...(x.refunds.length ? [`Money already went back on this order. ${x.refunds.join(". ")}.`] : []),
  ] : [];
  return (
    <>
      <Link href="/admin/invoices" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All invoices</Link>
      <PageHeader eyebrow={`${KIND_LABEL[row.kind]} · order ${order.code}`} title={row.number ?? "Draft invoice"}
        intro={f ? x.own ? <>Uploaded by {row.approvedByName}. It is dated {day(row.issuedAt!)}.</> : <>Approved by {row.approvedByName} on {fmtDateTime(row.issuedAt)}. It can’t be changed any more.</> : x.own ? "This customer has a GSTIN. Check the order below, make the invoice in your own accounts, then upload its PDF. It goes to the customer after that." : "Check it against the order. It gets its number and goes to the customer when you approve it."}
        actions={<>
          <a className="btn btn-outline" href={pdf} target="_blank" rel="noreferrer"><FileText size={16} strokeWidth={2.4} aria-hidden /> {f ? "Open the PDF" : "See the PDF"}</a>
          {f && row.kind === "invoice" && !x.own && <a className="btn btn-outline" href={`${pdf}?copies=3`} target="_blank" rel="noreferrer"><Download size={16} strokeWidth={2.4} aria-hidden /> Three copies</a>}
          {can(admin, "orders.view") && <Link className="btn btn-outline" href={`/admin/orders/${order.code}`}>Open the order</Link>}
        </>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {stops.length > 0 && <div role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold"><p>It can’t be {x.own ? "uploaded" : "approved"} yet:</p><ul className="ml-5 mt-1 list-disc">{stops.map(s => <li key={s}>{s}</li>)}</ul></div>}
        {notes.length > 0 && <ul className="grid gap-1 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">{notes.map(s => <li key={s}>{s}</li>)}</ul>}

        {draft && <InvoiceEditor id={row.id} version={row.version} status={row.status} initial={draft} sellerState={x.setup.gstin.slice(0, 2)} charged={x.charged} received={x.received} paidOnline={order.paymentStatus === "paid"} email={order.email} blocked={stops.length > 0} auto={x.auto} canEdit={approver && !cancelled} />}

        {f && <>
          {row.kind === "invoice" && cancelled && !row.closed && <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">This order was cancelled after the invoice was approved. Make a credit note below.</p>}
          <Card>
            <div className="grid gap-6 md:grid-cols-3">
              <Who title="Bill to" p={f.buyer} gstin={f.buyer.gstin} /><Who title="Deliver to" p={f.ship} />
              <div><h2 className="field-label">Place of supply</h2><p className="font-bold">{stateName(f.placeOfSupply)} ({f.placeOfSupply})</p>
                {f.corrects && <><h2 className="field-label mt-4">Against invoice</h2><p className="font-bold">{x.against ? <Link className="link-line" href={`/admin/invoices/${x.against.id}`}>{f.corrects.number}</Link> : f.corrects.number}, {f.corrects.date}</p><p className="mt-1">{f.corrects.reason}</p></>}</div>
            </div>
            <InvoiceLines lines={f.lines} totals={f.totals} credit={row.kind === "credit_note"} />
          </Card>
          {row.own && approver && (
            <Card>
              <h2 className="pw-h4">Wrong PDF, number or date?</h2>
              <p className="mt-2 font-semibold">Upload the right one here. The customer gets it by email again.</p>
              <OwnInvoice key={row.version} id={row.id} version={row.version} total={row.total} gstin={f.buyer.gstin} email={order.email} was={{ number: row.number!, date: row.issuedAt!.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), what: row.kind === "invoice" ? "Invoice" : "Credit note" }} />
            </Card>
          )}
          {(waits || row.irn) && (
            <Card>
              <h2 className="pw-h4">E-invoice</h2>
              {row.irn ? <><p className="mt-2 break-all font-bold">IRN {row.irn}</p>{row.irnAck && <p className="meta mt-1">Acknowledgement {row.irnAck}, {row.irnAckAt}</p>}</> : <>
                <p role="alert" className="mt-3 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">This customer has a GSTIN, so {KIND_LABEL[row.kind].toLowerCase()} {row.number} is not valid until it has its e-invoice number (IRN). The customer doesn’t get it before that.</p>
                {row.irnError && <p className="mt-3 font-bold">Last answer: {row.irnError}{row.irnTriedAt && x.auto && " The site asks again every few minutes."}</p>}
                {x.auto && approver && <RegisterNow id={row.id} />}
                {x.auto && <h3 className="field-label mt-6">Or add it by hand</h3>}
                <ol className="ml-5 mt-4 grid list-decimal gap-1 font-semibold">
                  <li>Make the e-invoice on the government portal or in your accounting software. Use the same number, date, GSTINs and amounts as on this page.</li>
                  <li>Download its JSON file, or scan its QR code and copy the text.</li>
                  <li>Add it here. The site checks that it belongs to this {row.kind === "invoice" ? "invoice" : "credit note"}, prints the QR code on it and sends it to the customer.</li>
                </ol>
                {approver && <IrnForm id={row.id} version={row.version} />}
              </>}
            </Card>
          )}
          {row.kind === "invoice" && !row.closed && (
            <Card>
              <h2 className="pw-h4">E-way bill</h2>
              <p className="mt-2 font-semibold">{row.ewayBill && !approver ? row.ewayBill : row.total > EWAY_ABOVE ? `Goods above ${rupees(EWAY_ABOVE)} usually need an e-way bill before they leave.` : `Usually not needed up to ${rupees(EWAY_ABOVE)}.`}</p>
              {approver && <EwayForm key={row.version} id={row.id} version={row.version} value={row.ewayBill ?? ""} own={row.own} />}
            </Card>
          )}
          <Card>
            <h2 className="pw-h4">Customer email</h2>
            <p className="mt-2 font-semibold">{row.emailedAt ? `Sent ${fmtDateTime(row.emailedAt)} to ${order.email}.` : waits ? "It goes out once the e-invoice number is added." : order.email ? "Not sent yet." : "There is no email address on this order. Download the PDF and send it another way."}</p>
            {row.emailError && <p className="mt-1 text-[15px]">Last try: {row.emailError}</p>}
            <p className="meta mt-1">The customer can also download it in Your orders.</p>
            {approver && order.email && !waits && <SendAgain id={row.id} sent={!!row.emailedAt} />}
          </Card>
          {row.kind === "invoice" && (
            <Card>
              <h2 className="pw-h4">Credit notes</h2>
              {x.credits.length > 0 && <ul className="mt-4 grid gap-3">{x.credits.map(c => (
                <li key={c.id} className="flex flex-wrap justify-between gap-3 rounded-xl border-2 border-ink px-4 py-3"><span><Link className="link-line font-extrabold" href={`/admin/invoices/${c.id}`}>{c.number}</Link><span className="meta block">{fmtDateTime(c.issuedAt)} · {c.final!.corrects!.reason}</span></span><b className="tabular-nums">{rupees(c.total)}</b></li>
              ))}</ul>}
              {row.closed ? <p className="mt-3 font-semibold">This invoice is credited in full. If the order still needs one, make a new invoice under “No invoice yet”.</p>
                : approver ? <CreditForm key={row.version} id={row.id} version={row.version} lines={x.left!.lines} left={x.left!.total} irn={!!f.buyer.gstin && !x.auto} own={row.own} /> : !x.credits.length && <p className="meta mt-2">None.</p>}
            </Card>
          )}
        </>}
      </div>
    </>
  );
}
