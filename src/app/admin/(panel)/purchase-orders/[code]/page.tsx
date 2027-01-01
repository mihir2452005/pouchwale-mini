import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { indiaToday, poOrder } from "@/server/item-codes";
import { knownBoxes } from "@/lib/po-sheet";
import { jobsOfOrder, sheetBase } from "@/server/production";
import { ART_LABEL } from "@/lib/production";
import { JobCard } from "@/components/admin/JobCard";
import { PoTools } from "@/components/admin/JobActions";
import { fmtDate } from "@/lib/catalog";
import { PurchaseOrderForm } from "@/components/admin/PurchaseOrder";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Production order" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const admin = await requireAdminPage(["po.manage", "orders.view"]);
  const o = await poOrder((await params).code);
  if (!o) notFound();
  const unpaid = o.status === "placed" && !["paid", "demo_unpaid"].includes(o.paymentStatus);
  const jobs = await jobsOfOrder(o.id);
  const manage = can(admin, "po.manage");
  const bases = new Map(await Promise.all(jobs.filter(v => manage && v.po).map(async v => [v.id, await sheetBase(v)] as const)));
  const early = !jobs.length && !o.po.number && ["placed", "artwork_pending"].includes(o.status);
  return (
    <>
      <Link href="/admin/purchase-orders" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All production orders</Link>
      <PageHeader eyebrow={`Placed ${fmtDateTime(o.placedAt)}`} title={o.code} intro={o.name} actions={<Status value={o.status} />} />
      {jobs.length > 0 && (
        <div className="grid gap-6">
          {jobs.map(v => (v.po ? <JobCard key={v.id} job={v}>{bases.has(v.id) && <PoTools jobId={v.id} layers={v.layers} base={bases.get(v.id)!} typed={knownBoxes(v.sheet?.typed)} />}</JobCard>
            : <Card key={v.id}><p className="font-extrabold">{v.variants > 1 ? `Variant ${v.slot} of ${v.variants}: ` : ""}{v.label}</p><p className="meta mt-1">{ART_LABEL[v.art]}. Its PO is made when the customer approves the design.</p></Card>))}
          {can(admin, "orders.view") && <Link href={`/admin/orders/${o.code}`} className="link-line justify-self-start font-bold">Open the full order</Link>}
        </div>
      )}
      {!jobs.length && <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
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
          <h2 className="pw-h4 mb-4">Production order</h2>
          {unpaid ? <p className="font-bold">This order isn’t paid yet. Make its PO once it is.</p>
            : early ? <p className="font-bold">The PO is made by itself when the customer approves the design.</p>
            : <PurchaseOrderForm orderId={o.id} po={o.po} canEdit={manage} cancelled={o.status === "cancelled"} today={indiaToday()} />}
        </Card>
      </div>}
    </>
  );
}
