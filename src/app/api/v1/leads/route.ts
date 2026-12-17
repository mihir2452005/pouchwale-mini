import { listLeads, listParamsFrom } from "@/server/queries";
import { json, paging, requireRead, resolveCaller, route } from "@/server/http";

/** GET /api/v1/leads — call-back requests, newest first. Needs leads:read. Filters: ?q ?status=new|contacted|closed ?from ?to ?limit ?offset. */
export const GET = route(async req => {
  const caller = await resolveCaller(req);
  requireRead(caller, "leads:read", "leads.view");
  const url = new URL(req.url);
  const { limit, offset } = paging(url);
  const { rows, total } = await listLeads({ ...listParamsFrom(k => url.searchParams.get(k)), limit, offset });
  return json({ data: rows.map(({ internalNotes: _n, ...l }) => l), meta: { total, limit, offset } });
});
