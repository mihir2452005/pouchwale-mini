import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { bridged } from "@/server/bridge";
import { loadAccount, versionOf } from "@/server/account";
import { getContent } from "@/server/site";
import CustomerLogin from "@/components/account/CustomerLogin";
import CustomerOrders from "@/components/account/CustomerOrders";
import LiveOrders from "@/components/account/LiveOrders";
import LocalOrders from "@/components/account/LocalOrders";

export async function generateMetadata(): Promise<Metadata> {
  const { account } = await getContent();
  return { title: account.title, robots: { index: false, follow: false }, alternates: { canonical: "/account" } };
}

/**
 * "Your orders" — the person button in the header. Sign in with mobile + OTP, then every order placed with that
 * mobile: tracking, full details, and any extra payment the team asked for, payable right here.
 */
export default async function AccountPage() {
  const { account: t } = await getContent();
  return (
    <>
      <section data-move="account.page" className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-8 pt-10 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">{t.chip}</p>
          <h1 className="pw-mega mt-4 text-white max-sm:!text-[44px]">{t.title}</h1>
          <p className="mt-3 max-w-[60ch] text-[16px] font-bold leading-[1.45] md:mt-5 md:text-[20px]">{t.lead}</p>
        </div>
      </section>
      <section data-move="account.list" className="bg-white">
        <div className="container-pw min-h-[50vh] pb-24 pt-10 md:pt-14">
          <Suspense fallback={<p className="meta" role="status">…</p>}>
            <Account />
          </Suspense>
        </div>
      </section>
    </>
  );
}

async function Account() {
  await connection(); // who is signed in is known only per request
  const view = await loadAccount();
  if (!view) {
    // the live website, and v1 can't be reached: say so, and show the orders as soon as it answers.
    // Without any backend to ask: only the orders placed from this browser.
    return bridged() ? <><LiveOrders shown={null} /><LocalOrders down /></> : <LocalOrders />;
  }
  if (!view.signedIn) return <CustomerLogin open={view.open} />;
  return (
    <>
      <LiveOrders shown={versionOf(view)} />
      <CustomerOrders mobile={view.mobile} name={view.name} orders={view.orders} payOn={view.payOn} />
    </>
  );
}
