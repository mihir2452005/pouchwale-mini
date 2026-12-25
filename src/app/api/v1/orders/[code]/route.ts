import { getOrder } from "@/server/queries";
import { json, requireRead, resolveCaller, route } from "@/server/http";

/** GET /api/v1/orders/:code — one order (e.g. PWM-123456) with its status history. Needs orders:read. */
export const GET = route<{ params: Promise<{ code: string }> }>(async (req, { params }) => {
  const caller = await resolveCaller(req);
  requireRead(caller, "orders:read", "orders.view");
  const { order, events } = await getOrder((await params).code);
  const { internalNotes: _notes, poNote: _poNote, poSavedBy: _poBy, ...rest } = order;
  return json({ data: { ...rest, history: events.map(e => ({ status: e.status, note: e.note, at: e.createdAt })) } });
});
