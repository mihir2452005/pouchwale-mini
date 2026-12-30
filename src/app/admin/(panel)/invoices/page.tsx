import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { INVOICE_TABS, currentMonth, getInvoiceSetup, isMonth, listInvoices, type InvoiceTab } from "@/server/invoices";
import { needsIrn, rupees, setupMissing } from "@/lib/invoice";
import { MakeInvoice } from "@/components/admin/InvoiceActions";
import { Empty, PageHeader, Pager, Status, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Invoices" };
const LIMIT = 50;
const TABS: Record<InvoiceTab, string> = { todo: "To approve", irn: "IRN needed", sent: "Approved", back: "Sent back", credits: "Credit notes", none: "No invoice yet" };
const EMPTY: Record<InvoiceTab, string> = { todo: "Nothing to approve", irn: "No e-invoice number is missing", sent: "No approved invoices", back: "Nothing is sent back", credits: "No credit notes", none: "Every finished order has an invoice" };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("invoices.view");
  const { get, offset } = await readParams(searchParams);
  const tab = INVOICE_TABS.find(t => t === get("tab")) ?? "todo";
  const q = get("q")?.trim().slice(0, 100) || undefined;
  const thisMonth = currentMonth();
  const month = isMonth(get("month")) ? get("month") : undefined;
  const [{ counts, rows, orders }, setup] = await Promise.all([listInvoices({ tab, q, month, limit: LIMIT, offset }), getInvoiceSetup()]);
  // a search that finds nothing here opens the first tab that has a match
  const elsewhere = q && !counts[tab] ? INVOICE_TABS.find(t => counts[t]) : undefined;
  if (elsewhere && !get("tab")) redirect(`/admin/invoices?tab=${elsewhere}&q=${encodeURIComponent(q!)}`);
  const missing = setupMissing(setup);
  const base = (t: string) => { const p = new URLSearchParams({ tab: t }); if (q) p.set("q", q); if (month) p.set("month", month); return p; };
  const link = "link-line font-bold";
  return (
    <>
      <PageHeader eyebrow="Accounts" title="Invoices" intro="A draft appears here when all the pouches of an order are made. It goes to the customer only after it is approved."
        actions={
          <form action="/api/v1/admin/invoices/export" className="flex flex-wrap items-end gap-2">
            <label><span className="field-label">Month for the GST return</span><input type="month" name="month" defaultValue={month ?? thisMonth} required className="field" /></label>
            <button className="btn btn-yellow"><Download size={17} strokeWidth={2.4} aria-hidden /> Excel</button>
          </form>
        } />
      {missing.length > 0 && (
        <p role="alert" className="mb-6 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          Nothing can be approved yet. Missing: {missing.join(", ")}. {can(admin, "invoices.setup") ? <Link className="link-line" href="/admin/invoice-setup">Fill it in at Invoice setup</Link> : "Ask the accountant to fill it in at Invoice setup."}
        </p>
      )}
      <form role="search" className="mb-6 flex flex-wrap items-end gap-3">
        {!q && tab !== "todo" && <input type="hidden" name="tab" value={tab} />}
        <label className="min-w-[220px] flex-1"><span className="field-label">Search</span><input name="q" defaultValue={q} className="field" placeholder="Order, invoice number, customer or GSTIN" /></label>
        {(tab === "sent" || tab === "credits") && <label><span className="field-label">Month</span><input type="month" name="month" defaultValue={month} className="field" /></label>}
        <button className="btn btn-ink">Apply</button>
      </form>
      <nav aria-label="Invoices" className="mb-5 flex flex-wrap gap-2 text-[14px] font-bold">
        {INVOICE_TABS.map(t => (
          <Link key={t} href={`?${base(t)}`} aria-current={t === tab ? "page" : undefined}
            className={`rounded-full border-2 border-ink px-4 py-1.5 ${t === tab ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{TABS[t]} ({counts[t]})</Link>
        ))}
      </nav>
      {tab === "none" ? (orders.length ? (
        <Table head={["Order", "Customer", "GSTIN", "Total", "Status", ""]}>
          {orders.map(x => (
            <tr key={x.id}>
              <td className="font-extrabold">{x.code}<span className="meta block">{fmtDateTime(x.placedAt)}</span></td><td>{x.name}</td><td>{x.gstin || "-"}</td>
              <td className="tabular-nums">{rupees(x.total)}{x.paymentStatus !== "paid" && <span className="meta block">Not paid online</span>}</td>
              <td><Status value={x.status} /></td>
              <td>{can(admin, ["invoices.approve", "orders.update"]) && <MakeInvoice orderId={x.id} />}</td>
            </tr>
          ))}
        </Table>
      ) : <Empty title={q ? "No orders match" : EMPTY.none} />) : rows.length ? (
        <Table head={[tab === "credits" ? "Credit note" : "Invoice", "Order", "Customer", "GSTIN", "Total", tab === "sent" || tab === "credits" || tab === "irn" ? "Email" : "Waiting since"]}>
          {rows.map(({ inv, order }) => {
            const buyer = inv.final?.buyer ?? inv.draft?.buyer;
            return (
              <tr key={inv.id}>
                <td><Link className={link} href={`/admin/invoices/${inv.id}`}>{inv.number ?? "Check draft"}</Link>{inv.issuedAt && <span className="meta block">{fmtDateTime(inv.issuedAt)}</span>}</td>
                <td>{order.code}{order.status === "cancelled" && <span className="meta block font-bold">Order cancelled{inv.closed || inv.kind === "credit_note" ? "" : ": credit note needed?"}</span>}</td>
                <td>{buyer?.name}</td><td>{buyer?.gstin || "-"}</td>
                <td className="font-bold tabular-nums">{rupees(inv.total)}{inv.closed && <span className="meta block">Credited in full</span>}</td>
                <td>{needsIrn(inv) ? <b>Waits for the IRN</b> : tab === "sent" || tab === "credits" ? (inv.emailedAt ? `Sent ${fmtDateTime(inv.emailedAt)}` : <b>Not sent</b>) : <>{fmtDateTime(tab === "back" ? inv.updatedAt : inv.createdAt)}{tab === "back" && <span className="meta block">{inv.backNote}</span>}{!order.email && <span className="meta block">No email on the order</span>}</>}</td>
              </tr>
            );
          })}
        </Table>
      ) : <Empty title={q || month ? "Nothing matches" : EMPTY[tab]} />}
      <Pager total={counts[tab]} limit={LIMIT} offset={offset} base={base(tab)} />
    </>
  );
}
