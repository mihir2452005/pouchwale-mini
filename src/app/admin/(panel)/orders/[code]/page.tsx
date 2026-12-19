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
import { artworkForAdmin } from "@/server/artwork";

export const metadata: Metadata = { title: "Order" };

const PAYMENT_LABEL: Record<string, string> = {
  paid: "Paid (verified with Razorpay)", pending: "Waiting for payment", failed: "Payment failed", demo_unpaid: "Demo order, no payment taken",
};

async function load(code: string) {
  try { return await getOrder(code); } catch (e) { if (e instanceof AppError && e.status === 404) notFound(); throw e; }
}

export default async function OrderPage({ params }: { params: Promise<{ code: string }> }) {
  const admin = await requireAdminPage("orders.view");
  const { order: o, events, customer, requests } = await load((await params).code);
  const artwork = await artworkForAdmin(o.id);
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
                  <p className="meta mt-1">{it.qty.toLocaleString("en-IN")} pcs at {inr(it.perPiece)} each · GST {inr(it.gst)}{it.artworkName ? ` · Artwork: ${it.artworkName}` : ""}</p>
                </li>
              ))}
            </ul>
            <dl className="mt-5 border-t-2 border-ink pt-3 text-[15px]">
              {row("Subtotal", inr(o.subtotal))}{row("GST", inr(o.gst))}{row("Shipping", o.shipping ? inr(o.shipping) : "Free")}
              <div className="flex justify-between gap-4 pt-2 text-[18px] font-extrabold"><dt>Total</dt><dd className="tabular-nums">{inr(o.total)}</dd></div>
            </dl>
            <dl className="mt-4 border-t-2 border-ink pt-3 text-[15px]">
              {row("Payment", PAYMENT_LABEL[o.paymentStatus] ?? o.paymentStatus)}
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
              <ArtworkReview orderId={o.id} status={o.status} feedback={o.artworkFeedback} files={artwork} canEdit={can(admin, "orders.update")} />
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
            <p className="mt-3 font-extrabold">{o.contactName}</p>
            <p className="font-semibold">{o.mobile}</p>
            <p className="mt-2 whitespace-pre-line">{o.address}</p>
            <p className="font-bold">{o.city ? `${o.city} · ` : ""}PIN {o.pincode}</p>
            {o.gstin && <p className="mt-2 text-[14px]"><span className="font-extrabold">GST number</span> {o.gstin}</p>}
            {customer && can(admin, "customers.view") && <Link href={`/admin/customers/${customer.id}`} className="link-line mt-3 inline-block font-bold">Customer profile</Link>}
          </Card>
          <Card>
            <h2 className="pw-h4">Ask the customer to pay</h2>
            <p className="meta mb-4 mt-1">For extra pieces made or anything else due. The customer pays it in Your orders on the shop.</p>
            <PaymentRequests orderId={o.id} orderCode={o.code} mobile={o.mobile} name={o.contactName} perPieceWithGst={perPieceWithGst}
              requests={requests} canEdit={can(admin, "orders.update")} cancelled={o.status === "cancelled"} />
          </Card>
          <Card>
            <h2 className="pw-h4 mb-4">Update</h2>
            <OrderEditor id={o.id} statuses={ORDER_STATUSES} canEdit={can(admin, "orders.update")}
              initial={{ status: o.status, courier: o.courier ?? "", awb: o.awb ?? "", internalNotes: o.internalNotes ?? "" }} />
          </Card>
        </div>
      </div>
    </>
  );
}
