import { cookies } from "next/headers";
import { connection } from "next/server";
import { loadAccount, versionOf } from "@/server/account";
import { CUSTOMER_COOKIE } from "@/server/customer";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/account-version - asked by an open Your orders page (components/account/LiveOrders.tsx): a fingerprint of
 * what this visitor's own page would show now, or null while it can't be read. No order details are in the answer.
 */
export const GET = route(async () => {
  await connection();
  // nobody is signed in here: nothing on the page can change, and v1 is not asked (or woken) for it
  if (!(await cookies()).has(CUSTOMER_COOKIE)) return json({ version: null });
  const view = await loadAccount();
  return json({ version: view && versionOf(view) });
});
