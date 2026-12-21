import { getCustomer } from "@/server/queries";
import { json, requireRead, resolveCaller, route } from "@/server/http";

/** GET /api/v1/customers/:id — one customer with their orders and enquiries. Needs customers:read. */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const caller = await resolveCaller(req);
  requireRead(caller, "customers:read", "customers.view");
  const c = await getCustomer((await params).id);
  const { notes: _notes, ...customer } = c.customer; // staff notes stay in the admin panel
  return json({
    data: {
      ...customer, orders: c.orders, spentPaise: c.spent, lastOrderAt: c.lastOrderAt,
      orderList: c.orderList.map(({ internalNotes: _n, ...o }) => o),
      enquiries: c.leadList.map(({ internalNotes: _n, ...l }) => l),
    },
  });
});
