"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Barcode, CalendarOff, History, ListTodo, FileCheck, FilePen, Layers, Printer, Scissors, ShoppingBag, Truck, SlidersHorizontal, ClipboardList, FileText, Gift, ImageUp, IndianRupee, Mail, MailCheck, ReceiptText, MousePointerClick, Globe, KeyRound, LayoutDashboard, MessageCircle, Package, PhoneCall, Plug, ScrollText, Tags, TrendingDown, UserCog, Users,
} from "lucide-react";
import { WORK_PERMS } from "@/lib/my-day";

export const NAV = [
  { href: "/admin/my-day", label: "My day", icon: ListTodo, perm: WORK_PERMS },
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, perm: "dashboard.view" },
  { href: "/admin/where-stop", label: "Where customers stop", icon: TrendingDown, perm: "dashboard.view" },
  { href: "/admin/orders", label: "Orders", icon: Package, perm: "orders.view" },
  { href: "/admin/artwork", label: "Artwork", icon: ImageUp, perm: ["artwork.manage", "artwork.design", "orders.update"] },
  { href: "/admin/purchase-orders", label: "Production orders", icon: ClipboardList, perm: "po.manage" },
  { href: "/admin/production/printing", label: "Printing", icon: Printer, perm: "production.printing" },
  { href: "/admin/production/lamination", label: "Lamination", icon: Layers, perm: "production.lamination" },
  { href: "/admin/production/slitting", label: "Slitting", icon: Scissors, perm: "production.slitting" },
  { href: "/admin/production/pouching", label: "Pouching", icon: ShoppingBag, perm: "production.pouching" },
  { href: "/admin/production/dispatch", label: "Dispatch", icon: Truck, perm: "production.dispatch" },
  { href: "/admin/holidays", label: "Holidays", icon: CalendarOff, perm: "orders.update" },
  { href: "/admin/invoices", label: "Invoices", icon: FileCheck, perm: "invoices.view" },
  { href: "/admin/payments", label: "Payments", icon: IndianRupee, perm: "orders.view" },
  { href: "/admin/customers", label: "Customers", icon: Users, perm: "customers.view" },
  { href: "/admin/customer-logs", label: "Customer logs", icon: History, perm: "customers.view" },
  { href: "/admin/enquiries", label: "Sample kits", icon: PhoneCall, perm: "leads.view" },
  { href: "/admin/content", label: "Website content", icon: FileText, perm: "content.edit" },
  { href: "/admin/order-pdf", label: "Order PDF", icon: ReceiptText, perm: "content.edit" },
  { href: "/admin/kit-pdf", label: "Sample kit PDF", icon: Gift, perm: "content.edit" },
  { href: "/admin/visual", label: "Visual editor", icon: MousePointerClick, perm: "content.edit" },
  { href: "/admin/catalog", label: "Prices & sizes", icon: Tags, perm: "catalog.edit" },
  { href: "/admin/item-codes", label: "Codes", icon: Barcode, perm: "catalog.edit" },
  { href: "/admin/production-setup", label: "Production setup", icon: SlidersHorizontal, perm: "catalog.edit" },
  { href: "/admin/invoice-setup", label: "Invoice setup", icon: FilePen, perm: "invoices.setup" },
  { href: "/admin/live", label: "Live website", icon: Globe, perm: "live.publish" },
  { href: "/admin/users", label: "Admins & roles", icon: UserCog, perm: "users.manage" },
  { href: "/admin/api-keys", label: "API keys", icon: KeyRound, perm: "apikeys.manage" },
  { href: "/admin/integrations", label: "Payments, OTP & email", icon: Plug, perm: "integrations.manage" },
  { href: "/admin/team-emails", label: "Team emails", icon: Mail, perm: "integrations.manage" },
  { href: "/admin/customer-emails", label: "Customer emails", icon: MailCheck, perm: "integrations.manage" },
  { href: "/admin/updates", label: "Customer updates", icon: MessageCircle, perm: "updates.manage" },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText, perm: "audit.view" },
] as const;

/** Side menu: only the screens this admin is allowed to open (the server checks again on every page and action). */
export default function Nav({ permissions, counts = {} }: { permissions: string[]; counts?: Record<string, number> }) {
  const path = usePathname();
  // someone who only designs sees just the orders given to them
  const own = !permissions.some(p => p === "artwork.manage" || p === "orders.update");
  const items = NAV.filter(i => [i.perm].flat().some(p => permissions.includes(p))).map(i => (own && i.href === "/admin/artwork" ? { ...i, label: "My designs" } : i));
  return (
    <nav aria-label="Admin" className="grid gap-1 sm:max-lg:grid-cols-2 md:max-lg:grid-cols-3">
      {items.map(({ href, label, icon: Icon }) => {
        const on = href === "/admin" ? path === "/admin" : path.startsWith(href);
        const n = counts[href] ?? 0, what = href === "/admin/purchase-orders" ? "without a PO" : href === "/admin/invoices" ? "to approve" : href === "/admin/live" ? "to send to the live website" : href === "/admin/enquiries" ? "to answer" : href.startsWith("/admin/production/") ? "to do" : permissions.some(p => p === "artwork.manage" || p === "orders.view" || p === "orders.update") ? "with artwork to check" : "to design or answer";
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={`flex items-center gap-3 rounded-full border-2 px-4 py-2.5 text-[14px] font-extrabold uppercase tracking-[0.03em] transition-colors duration-200 ${on ? "border-ink bg-ink text-white" : "border-transparent hover:border-ink hover:bg-white"}`}>
            <Icon size={18} strokeWidth={2.4} className="shrink-0" aria-hidden />{label}
            {n > 0 && (
              <span className="ml-auto grid min-w-6 place-items-center rounded-full border-2 border-ink bg-pink px-1.5 text-[12px] text-white"
                title={`${n} ${what}`}>{n}<span className="sr-only"> {what}</span></span>
            )}
          </Link>
        );
      })}
      {!items.length && <p className="meta px-4">Your role has no screens yet. Ask a superadmin for access.</p>}
    </nav>
  );
}
