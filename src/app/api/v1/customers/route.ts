import { listCustomers, listParamsFrom } from "@/server/queries";
import { json, paging, requireRead, resolveCaller, route } from "@/server/http";

/**
 * GET /api/v1/customers — customers with their order count and spend. Needs customers:read. Staff notes are left out.
 * Filters: ?q (name, mobile, email) ?status=ordered|enquiry_only ?from ?to ?sort=recent|spent|orders ?limit ?offset.
 */
export const GET = route(async req => {
  const caller = await resolveCaller(req);
  requireRead(caller, "customers:read", "customers.view");
  const url = new URL(req.url);
  const { limit, offset } = paging(url);
  const sort = url.searchParams.get("sort");
  const { rows, total } = await listCustomers({
    ...listParamsFrom(k => url.searchParams.get(k)), limit, offset,
    sort: sort === "spent" || sort === "orders" ? sort : "recent",
  });
  return json({
    data: rows.map(({ customer: { notes: _n, ...customer }, ...r }) => ({ ...customer, orders: r.orders, spentPaise: r.spent, lastOrderAt: r.lastOrderAt, enquiries: r.enquiries })),
    meta: { total, limit, offset },
  });
});
