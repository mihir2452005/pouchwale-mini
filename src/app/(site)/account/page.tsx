import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { hasDatabase } from "@/server/db";
import { getCustomerMobile, getCustomerOrders } from "@/server/customer";
import { getOtpConfig, getPaymentConfig } from "@/server/integrations";
import { demoLoginAllowed } from "@/server/otp";
import { getContent } from "@/server/site";
import CustomerLogin from "@/components/account/CustomerLogin";
import CustomerOrders from "@/components/account/CustomerOrders";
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
      <section className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-8 pt-10 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">{t.chip}</p>
          <h1 className="pw-mega mt-4 text-white max-sm:!text-[44px]">{t.title}</h1>
          <p className="mt-3 max-w-[60ch] text-[16px] font-bold leading-[1.45] md:mt-5 md:text-[20px]">{t.lead}</p>
        </div>
      </section>
      <section className="bg-white">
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
  // the live website keeps no orders: it lists the ones placed from this browser
  if (!hasDatabase()) return <LocalOrders />;
  const mobile = await getCustomerMobile();
  if (!mobile) {
    const open = Boolean(await getOtpConfig()) || demoLoginAllowed();
    return <CustomerLogin open={open} />;
  }
  const [{ name, orders }, pay] = await Promise.all([getCustomerOrders(mobile), getPaymentConfig()]);
  return <CustomerOrders mobile={mobile} name={name} orders={orders} payOn={Boolean(pay)} />;
}
