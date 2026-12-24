import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { getOrder } from "@/server/queries";
import { AppError } from "@/server/errors";
import { ORDER_STATUSES } from "@/server/db/schema";
import { inr } from "@/lib/catalog";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";
import { OrderEditor } from "@/components/admin/OrderEditor";
import { PaymentRequests } from "@/components/admin/PaymentRequests";
import { ArtworkReview } from "@/components/admin/ArtworkReview";
import { artworkForAdmin, designsOf } from "@/server/artwork";
import { getPricingForAdmin } from "@/server/site";
import { approvalDeadline, fmtDate, linePieces, variantsOf } from "@/lib/catalog";
import { CancelOrder, OrderDetails } from "@/components/admin/OrderActions";
import { CustomerMessages } from "@/components/admin/CustomerMessages";
import { UPDATE_EVENT_KEYS, getWhatsAppView, listCustomerMessages } from "@/server/whatsapp";

export const metadata: Metadata = { title: "Order" };

/** Read when the page is built for the admin (a dynamic page, never cached). */
const hasPassed = (d: Date) => Date.now() > d.getTime();

const PAYMENT_LABEL: Record<string, string> = {
  paid: "Paid (verified with Razorpay)", pending: "Waiting for payment", failed: "Payment failed", demo_unpaid: "Demo order, no payment taken",
};

async function load(code: string) {
  try { return await getOrder(code); } catch (e) { if (e instanceof AppError && e.status === 404) notFound(); throw e; }
}

export default async function OrderPage({ params }: { params: Promise<{ code: string }> }) {
  const admin = await requireAdminPage("orders.view");
  const { order: o, events, customer, requests } = await load((await params).code);
  const [artwork, { live: rules }, messages, wa] = await Promise.all([artworkForAdmin(o.id), getPricingForAdmin(), listCustomerMessages({ orderId: o.id }), getWhatsAppView()]);
  const designs = designsOf(o.items).map(d => ({ slot: d.slot, label: `${o.items[d.line]?.description.replace(/ · \d+ (designs?|variants?)$/, "") ?? ""}${d.of > 1 ? ` · ${d.variant}/${d.of}` : ""}` }));
  const deadline = approvalDeadline(o.placedAt, rules.approvalDays);
  // price of one more piece with GST, from the order's own price (first line), for "extra pieces" requests
  const first = o.items[0];
  const perPieceWithGst = first ? Math.round(first.perPiece * (1 + (o.subtotal ? o.gst / o.subtotal : 0))) : 0;
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-4 py-1.5"><dt className="text-fg2 font-semibold">{k}</dt><dd className="text-right font-bold">{v}</dd></div>;

  return (
    <>
      <Link href="/admin/orders" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All orders</Link>
      <PageHeader eyebrow={`Placed ${fmtDateTime(o.placedAt)}`} title={o.code} actions={<Status value={o.status} />} />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4">What was ordered</h2>
            <ul className="mt-4 grid gap-3">
              {o.items.map((it, i) => (
                <li key={i} className="rounded-xl border-2 border-ink p-4">
                  <div className="flex flex-wrap justify-between gap-3"><p className="font-extrabold">{it.description}</p><p className="font-extrabold tabular-nums">{inr(it.total)}</p></div>
                  {it.dims && <p className="meta mt-1">Size {it.dims.w} × {it.dims.h} mm, gusset {it.dims.g} mm</p>}
                  <p className="meta mt-1">{linePieces(it).toLocaleString("en-IN")} pouches at {inr(it.perPiece)} each · GST {inr(it.gst)}{it.artworkName ? ` · Artwork: ${it.artworkName}` : ""}</p>
                  {variantsOf(it) > 1 && <p className="meta mt-1 font-bold">{variantsOf(it)} variants × {it.qty.toLocaleString("en-IN")} pouches each</p>}
                </li>
              ))}
            </ul>
            <dl className="mt-5 border-t-2 border-ink pt-3 text-[15px]">
              {row("Subtotal", inr(o.subtotal))}{row("GST", inr(o.gst))}{row("Shipping", o.shipping ? inr(o.shipping) : "Free")}
              <div className="flex justify-between gap-4 pt-2 text-[18px] font-extrabold"><dt>Total</dt><dd className="tabular-nums">{inr(o.total)}</dd></div>
            </dl>
            <dl className="mt-4 border-t-2 border-ink pt-3 text-[15px]">
              {row("Payment", PAYMENT_LABEL[o.paymentStatus] ?? o.paymentStatus)}
              {o.phoneVerified === false && row("Mobile", "Not checked by OTP (demo order): it may not be the customer's. No WhatsApp updates go to it unless you press Send.")}
              {o.paidAt && row("Paid at", fmtDateTime(o.paidAt))}
              {o.razorpayPaymentId && row("Razorpay payment", <code>{o.razorpayPaymentId}</code>)}
              {o.razorpayOrderId && row("Razorpay order", <code>{o.razorpayOrderId}</code>)}
            </dl>
          </Card>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="pw-h4">Artwork</h2>
              {o.status === "artwork_pending" && <Status value="artwork_pending" />}
            </div>
            <div className="mt-4">
              <ArtworkReview orderId={o.id} status={o.status} feedback={o.artworkFeedback} files={artwork} designs={designs} canEdit={can(admin, "orders.update")} />
            </div>
            <div className="mt-5 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px]">
              {o.dispatchDueAt ? (
                <p><span className="font-extrabold">Dispatch by {fmtDate(o.dispatchDueAt)}</span>{" "}
                  {o.dispatchGuaranteed ? "· guaranteed (artwork approved in time)" : o.dispatchGuaranteed === false ? `· not guaranteed (approved more than ${rules.approvalDays} days after the order)` : ""}</p>
              ) : o.status === "cancelled" ? <p>Cancelled.</p> : ["placed", "artwork_pending"].includes(o.status) ? (
                <p><span className="font-extrabold">Approve by {fmtDate(deadline)}</span> to guarantee dispatch within {rules.dispatchDays} working days of approval
                  {hasPassed(deadline) ? " (this has passed: the date will show as estimated)" : ""}. Change these days in Prices &amp; sizes.</p>
              ) : <p className="meta">Approved before dispatch dates were saved on orders.</p>}
            </div>
          </Card>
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
          <Card>
            <h2 className="pw-h4">Deliver to</h2>
            <OrderDetails id={o.id} canEdit={can(admin, "orders.update")}
              initial={{ contactName: o.contactName, mobile: o.mobile, address: o.address, city: o.city, pincode: o.pincode, gstin: o.gstin ?? "" }}>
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
              optedIn={o.whatsappUpdates} moments={UPDATE_EVENT_KEYS.map(k => ({ key: k, label: wa.events[k].label }))} />
          </Card>
          <Card>
            <h2 className="pw-h4 mb-4">Update</h2>
            <OrderEditor id={o.id} statuses={ORDER_STATUSES} canEdit={can(admin, "orders.update")} revision={`${o.status}|${o.updatedAt.toISOString()}`}
              initial={{ status: o.status, courier: o.courier ?? "", awb: o.awb ?? "", internalNotes: o.internalNotes ?? "" }} />
          </Card>
          {can(admin, "orders.update") && (
            <Card>
              <h2 className="pw-h4 mb-4">{o.status === "cancelled" ? "Cancelled" : "Cancel order"}</h2>
              {o.status === "cancelled"
                ? <p className="text-[15px] font-semibold">This order is cancelled. To reopen it, pick another Status in Update and save.</p>
                : <CancelOrder id={o.id} code={o.code} paid={o.paymentStatus === "paid"} total={inr(o.total)} />}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
