"use client";

import Link from "next/link";
import { CloudOff, PackageOpen } from "lucide-react";
import { useCart } from "@/store/cart";
import { useContent, useFill } from "@/content/SiteProvider";
import OrderCard from "./OrderCard";

/**
 * Without a database (the live website): the orders placed from this browser, as the checkout saved them.
 * `down`: the real list can't be loaded at the moment. It says so, and never that there are no orders.
 */
export default function LocalOrders({ down = false }: { down?: boolean }) {
  const { account: t } = useContent();
  const fill = useFill();
  const { orders, ready } = useCart();
  if (!ready) return null;
  const notice = down && (
    <div role="status" className="stamp grid justify-items-start gap-3 !bg-yellow-tint p-6 md:p-10">
      <CloudOff size={36} strokeWidth={2.2} aria-hidden />
      <p className="pw-h3">{t.downTitle}</p>
      <p className="max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{t.downBody}</p>
    </div>
  );
  if (down && !orders.length) return notice;
  return (
    <div className="grid gap-6">
      {notice}
      <div>
        <h2 className="pw-h3">{t.localTitle}</h2>
        <p className="meta mt-1">{fill(t.localBody)}</p>
      </div>
      <div className="grid gap-6">
        {orders.map(o => <OrderCard key={o.id} order={o} hideCancelled />)}
        {/* shown only when no order card is (none saved, or all cancelled) */}
        {!down && <div className="stamp hidden justify-items-start gap-3 p-6 only:grid md:p-10">
          <PackageOpen size={36} strokeWidth={2.2} aria-hidden />
          <p className="pw-h3">{t.emptyTitle}</p>
          <Link href="/#order" className="btn btn-pink btn-pop mt-2">{t.emptyButton}</Link>
        </div>}
      </div>
    </div>
  );
}
