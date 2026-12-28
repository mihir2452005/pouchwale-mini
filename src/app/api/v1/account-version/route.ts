import { connection } from "next/server";
import { loadAccount, versionOf } from "@/server/account";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/account-version - asked by an open Your orders page (components/account/LiveOrders.tsx): a fingerprint of
 * what this visitor's own page would show now, or null while it can't be read. No order details are in the answer.
 */
export const GET = route(async () => {
  await connection();
  const view = await loadAccount();
  return json({ version: view && versionOf(view) });
});
