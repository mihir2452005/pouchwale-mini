import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { indiaToday, poOrder } from "@/server/item-codes";
import { fmtDate } from "@/lib/catalog";
import { PurchaseOrderForm } from "@/components/admin/PurchaseOrder";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Purchase order" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const admin = await requireAdminPage(["po.manage", "orders.view"]);
  const o = await poOrder((await params).code);
  if (!o) notFound();
  const unpaid = o.status === "placed" && !["paid", "demo_unpaid"].includes(o.paymentStatus);
  return (
    <>
      <Link href="/admin/purchase-orders" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All purchase orders</Link>
      <PageHeader eyebrow={`Placed ${fmtDateTime(o.placedAt)}`} title={o.code} intro={o.name} actions={<Status value={o.status} />} />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card className="self-start">
          <h2 className="pw-h4">What to make</h2>
          <ul className="mt-4 grid gap-3">
            {o.designs.map(d => (
              <li key={d.slot} className="rounded-xl border-2 border-ink p-4">
                <p className="text-[18px] font-extrabold">{d.code ?? "No item code yet"}</p>
                <p className="mt-1 font-bold">{d.label}</p>
                {d.dims && <p className="meta mt-1">Size {d.dims}</p>}
                <p className="meta mt-1">{d.pouches.toLocaleString("en-IN")} pouches</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[16px] font-extrabold">{o.pieces.toLocaleString("en-IN")} pouches in all</p>
          {o.dispatchDueAt && <p className="meta mt-1">Dispatch by {fmtDate(o.dispatchDueAt)}</p>}
          {can(admin, "orders.view") && <Link href={`/admin/orders/${o.code}`} className="link-line mt-4 inline-block font-bold">Open the full order</Link>}
        </Card>
        <Card className="self-start">
          <h2 className="pw-h4 mb-4">Purchase order</h2>
          {unpaid ? <p className="font-bold">This order isn’t paid yet. Make its PO once it is.</p>
            : <PurchaseOrderForm orderId={o.id} po={o.po} canEdit={can(admin, "po.manage")} cancelled={o.status === "cancelled"} today={indiaToday()} />}
        </Card>
      </div>
    </>
  );
}
