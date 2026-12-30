import { listLeads, listParamsFrom } from "@/server/queries";
import { json, paging, requireRead, resolveCaller, route } from "@/server/http";

/** GET /api/v1/leads — sample kit requests and call-backs, newest first. Needs leads:read. Filters: ?q ?status=new|contacted|sent|closed ?from ?to ?limit ?offset. */
export const GET = route(async req => {
  const caller = await resolveCaller(req);
  requireRead(caller, "leads:read", "leads.view");
  const url = new URL(req.url);
  const { limit, offset } = paging(url);
  const { rows, total } = await listLeads({ ...listParamsFrom(k => url.searchParams.get(k)), limit, offset });
  return json({ data: rows.map(({ internalNotes: _n, ...l }) => l), meta: { total, limit, offset } });
});
