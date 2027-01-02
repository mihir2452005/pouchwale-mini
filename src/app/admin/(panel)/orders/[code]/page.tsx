import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { getOrder } from "@/server/queries";
import { AppError } from "@/server/errors";
import { ORDER_STATUSES } from "@/server/db/schema";
import { inr } from "@/lib/catalog";
import { Card, PageHeader, Status, fmtDateTime, statusLabel } from "@/components/admin/ui";
import { AutoSteps } from "@/components/admin/AutoSteps";
import { AUTO_STEPS, rankOf } from "@/lib/pipeline";
import { TimerCard } from "@/components/admin/TimerCard";
import { closedOn, dueIfStarted, getCalendar, nextWorkingDay, timerOf } from "@/server/order-timer";
import { holidayDay } from "@/lib/holidays";
import { OrderEditor } from "@/components/admin/OrderEditor";
import { PaymentRequests } from "@/components/admin/PaymentRequests";
import { OrderChatCard } from "@/components/admin/OrderChatCard";
import { ArtworkCard } from "@/components/admin/ArtworkCard";
import { designsOf } from "@/server/artwork";
import { invoicesOfOrder } from "@/server/invoices";
import { rupees } from "@/lib/invoice";
import { InvoiceAgain, MakeInvoice } from "@/components/admin/InvoiceActions";
import { jobsOfOrder } from "@/server/production";
import { ART_LABEL, STAGE_LABEL, orderStatusOf } from "@/lib/production";
import { getPricingForAdmin } from "@/server/site";
import { fmtDate, indiaDate, linePieces, PAYMENT_WORD, paymentState, variantsOf } from "@/lib/catalog";
import { ADDRESS_CHANGED } from "@/lib/address";
import { codedItemsOf, indiaToday, poOf } from "@/server/item-codes";
import { GiveItemCodes, PurchaseOrderForm } from "@/components/admin/PurchaseOrder";
import { CancelOrder, OrderDetails } from "@/components/admin/OrderActions";
import { CustomerMessages } from "@/components/admin/CustomerMessages";
import { UPDATE_EVENT_KEYS, getWhatsAppView, listCustomerMessages } from "@/server/whatsapp";
import { getCustomerEmails } from "@/server/integrations";

export const metadata: Metadata = { title: "Order" };

const PAYMENT_LABEL: Record<string, string> = {
  paid: "Paid (verified with Razorpay)", pending: "Waiting for payment", failed: "Payment failed", demo_unpaid: "Demo order, no payment taken",
};

async function load(code: string) {
  try { return await getOrder(code); } catch (e) { if (e instanceof AppError && e.status === 404) notFound(); throw e; }
}

export default async function OrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // the team emails link here: an artwork manager goes to the same order on their own screen
  const me = await requireAdminPage();
  if (!can(me, "orders.view") && can(me, ["artwork.manage", "artwork.design"])) redirect(`/admin/artwork/${encodeURIComponent(code)}`);
  if (!can(me, "orders.view") && can(me, "po.manage")) redirect(`/admin/purchase-orders/${encodeURIComponent(code)}`);
  if (!can(me, "orders.view") && can(me, "invoices.view")) redirect(`/admin/invoices?q=${encodeURIComponent(code)}`);
  const admin = await requireAdminPage("orders.view");
  const { order: o, events, customer, requests } = await load(code);
  const [invoices, coded, po, jobs, { live: rules }, messages, wa, mail, calendar] = await Promise.all([invoicesOfOrder(o.id), codedItemsOf(o), poOf(o), jobsOfOrder(o.id), getPricingForAdmin(), listCustomerMessages({ orderId: o.id }), getWhatsAppView(), getCustomerEmails(), getCalendar()]);
  const closed = closedOn(calendar), restart = dueIfStarted(o, closed);
  const timer = timerOf(o, events.findLast(e => e.status === "artwork_approved")?.createdAt ?? o.placedAt, calendar);
  // price of one more piece with GST, from the order's own price (first line), for "extra pieces" requests
  const first = o.items[0];
  const perPieceWithGst = first ? Math.round(first.perPiece * (1 + (o.subtotal ? o.gst / o.subtotal : 0))) : 0;
  // an order still waiting for its online payment gets its codes, and can have a PO, once it is paid
  const arrived = o.paymentStatus === "paid" || o.paymentStatus === "demo_unpaid";
  const moved = events.find(e => e.note.startsWith(ADDRESS_CHANGED)); // newest first
  const codeless = arrived && !["cancelled", "placed", "artwork_pending"].includes(o.status) && !jobs.length && !coded.some(d => d.code);
  // what can be picked by hand: an order with production orders moves on by itself, up to dispatched
  const early = ["placed", "artwork_pending"] as const;
  const picks: readonly string[] = jobs.length
    ? o.status === "cancelled" ? ["cancelled", orderStatusOf(jobs, designsOf(o.items).length)] : ["dispatched", "delivered"].includes(o.status) ? ["dispatched", "delivered"] : [o.status]
    : (early as readonly string[]).includes(o.status) ? early : ORDER_STATUSES.filter(s => s === o.status || (s !== "cancelled" && s !== "artwork_approved"));
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-4 py-1.5"><dt className="text-fg2 font-semibold">{k}</dt><dd className="text-right font-bold">{v}</dd></div>;

  return (
    <>
      <Link href="/admin/orders" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All orders</Link>
      <PageHeader eyebrow={`Placed ${fmtDateTime(o.placedAt)}${o.oldCode ? ` · before: ${o.oldCode}` : ""}`} title={o.code} actions={<Status value={o.status} />} />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4">What was ordered</h2>
            <ul className="mt-4 grid gap-3">
              {o.items.map((it, i) => (
                <li key={i} className="rounded-xl border-2 border-ink p-4">
                  <div className="flex flex-wrap justify-between gap-3"><p className="font-extrabold">{it.description}</p><p className="font-extrabold tabular-nums">{inr(it.total)}</p></div>
                  {it.dims && <p className="meta mt-1">Size H {it.dims.h} × W {it.dims.w} mm, gusset {it.dims.g} mm</p>}
                  <p className="meta mt-1">{linePieces(it).toLocaleString("en-IN")} pouches at {inr(it.perPiece)} each · GST {inr(it.gst)}{it.artworkName ? ` · Artwork: ${it.artworkName}` : ""}</p>
                  {variantsOf(it) > 1 && <p className="meta mt-1 font-bold">{variantsOf(it)} variants × {it.qty.toLocaleString("en-IN")} pouches each</p>}
                  {coded.some(d => d.line === i && d.code) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2"><span className="meta">Item code{variantsOf(it) > 1 ? "s" : ""}</span>
                      {coded.filter(d => d.line === i && d.code).map(d => <span key={d.slot} title={d.label} className="rounded-full border-2 border-ink bg-yellow-tint px-3 py-0.5 text-[14px] font-extrabold">{d.code}</span>)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {codeless && can(admin, "orders.update") && <GiveItemCodes orderId={o.id} />}
            <dl className="mt-5 border-t-2 border-ink pt-3 text-[15px]">
              {row("Subtotal", inr(o.subtotal))}{row("GST", inr(o.gst))}{row("Shipping", o.shipping ? inr(o.shipping) : "Free")}
              <div className="flex justify-between gap-4 pt-2 text-[18px] font-extrabold"><dt>Total</dt><dd className="tabular-nums">{inr(o.total)}</dd></div>
            </dl>
            <dl className="mt-4 border-t-2 border-ink pt-3 text-[15px]">
              {row("Payment", o.paymentStatus === "paid" && o.refunded > 0 ? PAYMENT_WORD[paymentState({ paid: true, amount: o.total, refunded: o.refunded })] : PAYMENT_LABEL[o.paymentStatus] ?? o.paymentStatus)}
              {o.phoneVerified === false && row("Mobile", "Not checked by OTP (demo order): it may not be the customer's. No WhatsApp updates go to it unless you press Send.")}
              {o.paidAt && row("Paid at", fmtDateTime(o.paidAt))}
              {o.refunded > 0 && row("Refunded", o.refunded >= o.total ? `${inr(o.refunded)} (in full)` : inr(o.refunded))}
              {o.razorpayPaymentId && row("Razorpay payment", <code>{o.razorpayPaymentId}</code>)}
              {o.razorpayOrderId && row("Razorpay order", <code>{o.razorpayOrderId}</code>)}
            </dl>
          </Card>
          <ArtworkCard order={o} admin={admin} rules={rules} seesPhone />
          <OrderChatCard orderId={o.id} admin={admin} />
          <Card>
            <h2 className="pw-h4">History</h2>
            <ol className="mt-4 grid gap-3">
              {events.map(e => (
                <li key={e.id} className="flex gap-3"><Status value={e.status} /><div><p className="text-[14px] font-bold">{fmtDateTime(e.createdAt)}</p>{e.note && <p className="text-[15px]">{e.note}</p>}</div></li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="grid content-start gap-6">
          {arrived && (timer || ["placed", "artwork_pending"].includes(o.status)) && (
            <Card>
              <h2 className="pw-h4 mb-4">Dispatch timer</h2>
              {timer ? <TimerCard id={o.id} canEdit={can(admin, "orders.update")} due={o.dispatchDueAt!.toISOString()} dueText={fmtDate(o.dispatchDueAt!)} dueDate={indiaDate(o.dispatchDueAt!)}
                left={timer.left} edited={timer.edited} pausedDays={timer.pausedDays} stopped={o.timerStoppedAt ? { at: o.timerStoppedAt.toISOString(), text: fmtDateTime(o.timerStoppedAt), restart: fmtDate(restart!) } : null}
                holidays={timer.holidays.map(h => `${fmtDate(holidayDay(h.date))}: ${h.name}`)} next={nextWorkingDay(closed)} today={indiaDate(new Date())} />
                : <p className="text-[15px] font-semibold">It starts when the customer approves the artwork of every variant.</p>}
            </Card>
          )}
          {arrived && jobs.length > 0 && (
            <Card>
              <h2 className="pw-h4 mb-4">Production</h2>
              <ul className="grid gap-3">
                {jobs.map(v => (
                  <li key={v.id} className="rounded-xl border-2 border-ink p-4">
                    <p className="font-extrabold">{v.po ? `${v.code} · PO ${v.po}` : v.variants > 1 ? `Variant ${v.slot} of ${v.variants}` : "Artwork"}</p>
                    <p className="meta mt-1">{v.stage ? (v.stage === "done" ? "Dispatched" : `Now in ${STAGE_LABEL[v.stage]}`) : ART_LABEL[v.art]}</p>
                  </li>
                ))}
              </ul>
              {jobs.some(v => v.po) && <Link href={`/admin/purchase-orders/${o.code}`} className="link-line mt-4 inline-block font-bold">Open the production orders</Link>}
            </Card>
          )}
          {arrived && !jobs.length && (po.number || !(early as readonly string[]).includes(o.status)) && (
            <Card>
              <h2 className="pw-h4 mb-4">Production order</h2>
              <PurchaseOrderForm orderId={o.id} po={po} canEdit={can(admin, "po.manage")} cancelled={o.status === "cancelled"} today={indiaToday()} />
            </Card>
          )}
          {arrived && (invoices.length > 0 || rankOf(o.status) >= 3) && (
            <Card>
              <h2 className="pw-h4 mb-4">Invoice</h2>
              <ul className="grid gap-3">
                {invoices.map(x => (
                  <li key={x.id} className="rounded-xl border-2 border-ink p-4">
                    <p className="flex flex-wrap justify-between gap-3 font-extrabold">{can(admin, "invoices.view") ? <Link className="link-line" href={`/admin/invoices/${x.id}`}>{x.number ?? "Draft invoice"}</Link> : x.number ?? "Draft invoice"}<span className="tabular-nums">{rupees(x.total)}</span></p>
                    <p className="meta mt-1">{x.kind === "credit_note" ? `Credit note, ${fmtDateTime(x.issuedAt)}` : x.status === "approved" ? `Approved ${fmtDateTime(x.issuedAt)}${x.closed ? ", credited in full" : ""}${x.waitsForIrn ? ", waiting for its e-invoice number" : ""}` : x.status === "sent_back" ? "Sent back by the accountant" : "Waiting for the accountant"}</p>
                    {x.status === "sent_back" && <><p className="mt-2 rounded-xl border-2 border-ink bg-pink-tint px-3 py-2 text-[15px] font-bold">To correct: {x.backNote}</p>{can(admin, ["orders.update", "invoices.approve"]) && <InvoiceAgain id={x.id} />}</>}
                  </li>
                ))}
              </ul>
              {o.status !== "cancelled" && !invoices.some(x => x.kind === "invoice" && !x.closed) && can(admin, ["orders.update", "invoices.approve"]) && <div className={invoices.length ? "mt-4" : ""}><MakeInvoice orderId={o.id} stay /></div>}
            </Card>
          )}
          <Card>
            <h2 className="pw-h4">Deliver to</h2>
            {moved && <p className="mt-3 rounded-xl border-2 border-ink bg-yellow px-3 py-2 text-[14px] font-bold">The customer changed the address on {fmtDateTime(moved.createdAt)}. The old one is in History.</p>}
            <OrderDetails id={o.id} canEdit={can(admin, "orders.update")}
              initial={{ contactName: o.contactName, mobile: o.mobile, email: o.email ?? "", address: o.address, city: o.city, pincode: o.pincode, gstin: o.gstin ?? "" }}>
              {customer && can(admin, "customers.view") && <Link href={`/admin/customers/${customer.id}`} className="link-line font-bold">Customer profile</Link>}
            </OrderDetails>
          </Card>
          <Card>
            <h2 className="pw-h4">Ask the customer to pay</h2>
            <p className="meta mb-4 mt-1">For extra pouches made or anything else due. The customer pays it in Your orders on the shop.</p>
            <PaymentRequests orderId={o.id} orderCode={o.code} mobile={o.mobile} name={o.contactName} perPieceWithGst={perPieceWithGst}
              requests={requests} canEdit={can(admin, "orders.update")} cancelled={o.status === "cancelled"} />
          </Card>
          <Card>
            <h2 className="pw-h4 mb-4">Customer messages</h2>
            <CustomerMessages orderId={o.id} messages={messages} canSend={can(admin, "orders.update")} enabled={wa.enabled}
              optedIn={o.whatsappUpdates} email={o.email} emailOn={mail.enabled && mail.ready} moments={UPDATE_EVENT_KEYS.map(k => ({ key: k, label: wa.events[k].label }))} />
          </Card>
          {o.autoDispatchAt && rankOf(o.status) >= 1 && (
            <Card>
              <h2 className="pw-h4 mb-4">Automatic steps</h2>
              <AutoSteps id={o.id} canEdit={can(admin, "orders.update") && !o.timerStoppedAt} held={o.autoHeldAt && rankOf(o.status) <= 3 ? fmtDateTime(o.autoHeldAt) : null}
                steps={AUTO_STEPS.map(s => ({ label: statusLabel(s.status).replace(/^./, c => c.toUpperCase()), when: fmtDateTime(o[s.at]!), done: rankOf(o.status) >= rankOf(s.status) }))} />
            </Card>
          )}
          <Card>
            <h2 className="pw-h4 mb-4">Update</h2>
            <OrderEditor id={o.id} statuses={picks} canEdit={can(admin, "orders.update")} revision={`${o.status}|${o.updatedAt.toISOString()}`}
              initial={{ status: o.status, courier: o.courier ?? "", awb: o.awb ?? "", internalNotes: o.internalNotes ?? "" }} />
          </Card>
          {can(admin, "orders.update") && (
            <Card>
              <h2 className="pw-h4 mb-4">{o.status === "cancelled" ? "Cancelled" : "Cancel order"}</h2>
              {o.status === "cancelled"
                ? <p className="text-[15px] font-semibold">This order is cancelled. To reopen it, pick the other Status in Update and save.</p>
                : <CancelOrder id={o.id} code={o.code} paid={o.paymentStatus === "paid"} total={inr(o.total)} />}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
