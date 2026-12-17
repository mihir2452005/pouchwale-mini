import { z } from "zod";
import { FUNNEL_EVENTS } from "@/server/db/schema";
import { recordEvent } from "@/server/store";
import { rateLimit } from "@/server/rate-limit";
import { route } from "@/server/http";

const Event = z.object({
  type: z.enum(FUNNEL_EVENTS).exclude(["order_placed"]), // orders are counted by the server when they are placed
  visitorId: z.string().regex(/^[\w-]{8,64}$/),
  path: z.string().startsWith("/").max(300),
  referrer: z.string().max(500).nullish(),
});

const device = (ua: string) => (/iPad|Tablet/i.test(ua) ? "tablet" : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "desktop");
/** Keep only the referring site, never the full address (it can carry personal details in its query string). */
const site = (ref?: string | null) => { try { return ref ? new URL(ref).host : null; } catch { return null; } };

/** POST /api/v1/events — anonymous visit and funnel counting from the shop (see the cookie policy). */
export const POST = route(async req => {
  const e = Event.parse(await req.json());
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").trim();
  await rateLimit(`events:${ip}`, 120, 60);
  await recordEvent({
    type: e.type, visitorId: e.visitorId, path: e.path.split("?")[0], referrer: site(e.referrer),
    device: device(req.headers.get("user-agent") ?? ""),
  });
  return new Response(null, { status: 204 });
});
