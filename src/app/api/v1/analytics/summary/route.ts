import { getSummary, rangeFromDays } from "@/server/analytics";
import { json, requireRead, resolveCaller, route } from "@/server/http";

/** GET /api/v1/analytics/summary?days=7|30|90|365 — the dashboard figures. Needs analytics:read. Money in paise. */
export const GET = route(async req => {
  const caller = await resolveCaller(req);
  requireRead(caller, "analytics:read", "dashboard.view");
  const days = Number(new URL(req.url).searchParams.get("days")) || 30;
  return json({ data: await getSummary(rangeFromDays(days)) });
});
