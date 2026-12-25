import { listOrders, listParamsFrom } from "@/server/queries";
import { json, paging, requireRead, resolveCaller, route } from "@/server/http";

/**
 * GET /api/v1/orders — orders, newest first. Needs an API key with orders:read (or an admin with orders.view).
 * Filters: ?q (order number, name, mobile, pincode) ?status ?from ?to (YYYY-MM-DD, India time) ?limit ?offset.
 * Money is in paise.
 */
export const GET = route(async req => {
  const caller = await resolveCaller(req);
  requireRead(caller, "orders:read", "orders.view");
  const url = new URL(req.url);
  const { limit, offset } = paging(url);
  const { rows, total } = await listOrders({ ...listParamsFrom(k => url.searchParams.get(k)), limit, offset });
  return json({ data: rows.map(({ internalNotes: _notes, poNote: _poNote, poSavedBy: _poBy, ...o }) => o), meta: { total, limit, offset } });
});
