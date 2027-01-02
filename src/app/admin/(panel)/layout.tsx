import { Suspense } from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import Logo from "@/components/ui/Logo";
import AutoRefresh from "@/components/admin/AutoRefresh";
import Nav from "@/components/admin/Nav";
import SideMenu from "@/components/admin/SideMenu";
import { can, requireAdminPage } from "@/server/auth";
import { artworkWaitingCount, designWaitingCount } from "@/server/artwork";
import { invoicesWaiting } from "@/server/invoices";
import { stageCounts } from "@/server/production";
import { poWaitingCount } from "@/server/item-codes";
import { liveWaitingCount } from "@/server/live";
import { leadsWaitingCount } from "@/server/queries";
import { ARTWORK_PERMS, DESIGN_PERMS, STAGE_PERMS, managedLogin } from "@/server/permissions";
import { stagePerm, type Stage } from "@/lib/production";
import { logout } from "../actions";

/** The admin frame: brand bar, side menu by permission, and the logged-in admin. Everything here needs a session. */
async function Shell({ children }: { children: React.ReactNode }) {
  // each page checks two-step login itself, so "Your account" stays reachable to set it up
  const admin = await requireAdminPage(undefined, { allowWithout2fa: true });
  const who = (
    <>
      <span className="block text-[15px] font-extrabold">{admin.name}</span>
      <span className="meta block break-words">{admin.roleName ?? "No role"} · {admin.email}</span>
    </>
  );
  // orders whose artwork is waiting to be checked, shown beside Artwork (or Orders, for someone who only looks at orders)
  const [artwork, po, invoices, stages, leads, live] = await Promise.all([
    can(admin, ["orders.view", ...ARTWORK_PERMS]) ? artworkWaitingCount().catch(() => 0) : can(admin, "artwork.design") ? designWaitingCount(admin.id).catch(() => 0) : 0,
    can(admin, "po.manage") ? poWaitingCount().catch(() => 0) : 0,
    can(admin, "invoices.approve") ? invoicesWaiting().catch(() => 0) : 0,
    can(admin, STAGE_PERMS) ? stageCounts().catch((): Record<string, number> => ({})) : {} as Record<string, number>,
    can(admin, "leads.update") ? leadsWaitingCount().catch(() => 0) : 0,
    can(admin, "live.publish") ? liveWaitingCount().catch(() => 0) : 0,
  ]);
  const counts: Record<string, number> = { [can(admin, DESIGN_PERMS) ? "/admin/artwork" : "/admin/orders"]: artwork, "/admin/purchase-orders": po, "/admin/invoices": invoices, "/admin/enquiries": leads, "/admin/live": live, ...Object.fromEntries(Object.entries(stages).filter(([s]) => can(admin, stagePerm(s as Stage))).map(([s, n]) => [`/admin/production/${s}`, n])) };
  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[264px_1fr]">
      <aside className="border-b-2 border-ink bg-yellow p-5 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r-2">
        <div className="flex items-center justify-between gap-3">
          <Link href="/admin" aria-label="Admin home"><Logo className="h-11" /></Link>
          <span className="chip !bg-pink !text-white">Admin</span>
        </div>
        <SideMenu waiting={Object.values(counts).reduce((a, b) => a + b, 0)}>
        <div className="mt-6"><Nav permissions={admin.permissions} counts={counts} /></div>
        <div className="mt-8 border-t-2 border-ink pt-5">
          {managedLogin(admin) ? <div className="px-2 py-1.5">{who}</div>
            : <Link href="/admin/account" className="block rounded-xl px-2 py-1.5 hover:bg-white">{who}</Link>}
          <div className="mt-3 flex flex-wrap gap-3">
            <form action={logout}><button className="link-action text-[14px]"><LogOut size={16} strokeWidth={2.4} aria-hidden /> Log out</button></form>
            <Link href="/" className="link-action text-[14px]" target="_blank">View the shop</Link>
          </div>
        </div>
        </SideMenu>
      </aside>
      <AutoRefresh />
      <main className="min-w-0 px-4 py-8 md:px-8 lg:px-10">{children}</main>
    </div>
  );
}

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="p-10 text-[16px] font-bold">Loading the admin panel…</p>}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
