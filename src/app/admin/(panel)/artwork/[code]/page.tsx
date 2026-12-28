import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { ownOrdersOnly, worksOn } from "@/server/designers";
import { DESIGN_PERMS } from "@/server/permissions";
import { artworkOrder } from "@/server/artwork";
import { getPricingForAdmin } from "@/server/site";
import { linePieces, variantsOf } from "@/lib/catalog";
import { ArtworkCard } from "@/components/admin/ArtworkCard";
import { OrderChatCard } from "@/components/admin/OrderChatCard";
import { Card, PageHeader, Status, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Artwork" };

export default async function ArtworkOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const admin = await requireAdminPage(DESIGN_PERMS);
  const o = await artworkOrder((await params).code);
  if (!o || !(await worksOn(admin, o.id))) notFound();
  const { live: rules } = await getPricingForAdmin();
  const unpaid = o.status === "placed" && !["paid", "demo_unpaid"].includes(o.paymentStatus);
  return (
    <>
      <Link href="/admin/artwork" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> {ownOrdersOnly(admin) ? "My designs" : "All artwork"}</Link>
      <PageHeader eyebrow={`Placed ${fmtDateTime(o.placedAt)}`} title={o.code} intro={o.name} actions={<Status value={o.status} />} />
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        {unpaid ? <Card><p className="font-bold">This order isn’t paid yet. The customer can send artwork once it is.</p></Card>
          : <ArtworkCard order={o} admin={admin} rules={rules} />}
        <div className="grid content-start gap-6">
          <OrderChatCard orderId={o.id} admin={admin} />
          <Card className="self-start">
            <h2 className="pw-h4">What to print</h2>
            <ul className="mt-4 grid gap-3">
              {o.items.map((it, i) => (
                <li key={i} className="rounded-xl border-2 border-ink p-4">
                  <p className="font-extrabold">{it.description}</p>
                  {it.dims && <p className="meta mt-1">Size H {it.dims.h} × W {it.dims.w} mm, gusset {it.dims.g} mm</p>}
                  <p className="meta mt-1">{linePieces(it).toLocaleString("en-IN")} pouches{variantsOf(it) > 1 ? ` · ${variantsOf(it)} variants × ${it.qty.toLocaleString("en-IN")} each` : ""}</p>
                </li>
              ))}
            </ul>
            {can(admin, "orders.view") && <Link href={`/admin/orders/${o.code}`} className="link-line mt-4 inline-block font-bold">Open the full order</Link>}
          </Card>
        </div>
      </div>
    </>
  );
}
