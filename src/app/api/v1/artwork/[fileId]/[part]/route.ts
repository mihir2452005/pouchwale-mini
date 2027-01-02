import { randomUUID } from "node:crypto";
import { ORDER_CODE } from "@/lib/order-code";
import { badRequest, forbidden, notFound, tooMany } from "@/server/errors";
import { route, json, errorPayload, readBodyLimited } from "@/server/http";
import { clientIpFrom } from "@/server/client-ip";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { PART_BYTES, savePart } from "@/server/artwork";
import { BRIDGE_HEADERS, bridged, openRequest, runBridged } from "@/server/bridge";
import { forwardArtworkPart, shopClosedHere } from "@/server/v1-client";

/**
 * PUT /api/v1/artwork/:fileId/:part — one piece (up to 4 MB) of an artwork file the customer is sending.
 * Headers: x-order (the order number) and, for the browser that placed the order, x-artwork-pass; a customer signed
 * in to Your orders needs no pass. Only from the shop's own pages (the Origin must be this site).
 */
/** Live website only: at most 400 pieces an hour per visitor (v1 counts again, in its database). */
const pieces = new Map<string, { n: number; until: number }>();
function allowPiece(ip: string) {
  const now = Date.now();
  if (pieces.size > 10_000) pieces.clear();
  const e = pieces.get(ip);
  if (!e || e.until < now) { pieces.set(ip, { n: 1, until: now + 3_600_000 }); return true; }
  return ++e.n <= 400;
}

export const PUT = route<{ params: Promise<{ fileId: string; part: string }> }>(async (req, { params }) => {
  const { fileId, part } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(fileId) || !/^\d{1,6}$/.test(part)) throw notFound();
  const origin = req.headers.get("origin");
  // browsers always send Origin on a PUT; only v1's sealed messages from the live website come without one
  if (!origin && !req.headers.has(BRIDGE_HEADERS.nonce)) throw forbidden();
  if (origin) {
    // "Origin: null" (sandboxed pages, some redirects) or a malformed value is not this site: 403, not a crash
    let host: string;
    try { host = new URL(origin).host; } catch { throw forbidden(); }
    if (host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) throw forbidden();
  }
  const path = `/api/v1/artwork/${fileId}/${part}`;
  // the live website keeps no files: the piece goes on to v1, sealed (see src/server/bridge.ts)
  if (bridged()) {
    // the live website has no database for limits: a per-visitor count in memory keeps one visitor from tying it up
    if (!allowPiece(clientIpFrom(req.headers))) throw tooMany();
    return forwardArtworkPart(path, req, PART_BYTES);
  }

  // on v1, a piece the live website forwarded: sealed, with the visitor's details inside
  if (req.headers.has(BRIDGE_HEADERS.nonce)) {
    const msg = await openRequest(req, path, PART_BYTES + 64 * 1024);
    if (!msg) throw notFound();
    const a = (msg.meta.artwork ?? {}) as { order?: unknown; pass?: unknown };
    return runBridged(msg.visitor, async () => {
      try {
        await receive(fileId, part, String(a.order ?? ""), typeof a.pass === "string" ? a.pass : null, msg.tail);
        return msg.reply(200, { ok: true });
      } catch (err) {
        const { status, body } = errorPayload(err, randomUUID(), path);
        return msg.reply(status, body);
      }
    });
  }

  // v1's shop is closed to visitors who didn't come through the live website
  if (await shopClosedHere()) throw notFound();
  const body = await readBodyLimited(req, PART_BYTES);
  await receive(fileId, part, req.headers.get("x-order") ?? "", req.headers.get("x-artwork-pass"), body);
  return json({ ok: true });
});

async function receive(fileId: string, part: string, code: string, pass: string | null, body: Buffer) {
  if (!ORDER_CODE.test(code)) throw badRequest();
  const { ip } = await clientInfo();
  await rateLimit(`artwork-part:${ip}`, 400, 3600);
  if (body.length > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  await savePart(fileId, Number(part), body, code, pass);
}
