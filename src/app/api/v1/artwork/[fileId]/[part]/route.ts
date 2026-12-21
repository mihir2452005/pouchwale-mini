import { randomUUID } from "node:crypto";
import { badRequest, forbidden, notFound } from "@/server/errors";
import { route, json, errorPayload } from "@/server/http";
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
export const PUT = route<{ params: Promise<{ fileId: string; part: string }> }>(async (req, { params }) => {
  const { fileId, part } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(fileId) || !/^\d{1,6}$/.test(part)) throw notFound();
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) throw forbidden();
  const path = `/api/v1/artwork/${fileId}/${part}`;
  // the live website keeps no files: the piece goes on to v1, sealed (see src/server/bridge.ts)
  if (bridged()) return forwardArtworkPart(path, req, PART_BYTES);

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
  if (Number(req.headers.get("content-length")) > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  const body = Buffer.from(await req.arrayBuffer());
  await receive(fileId, part, req.headers.get("x-order") ?? "", req.headers.get("x-artwork-pass"), body);
  return json({ ok: true });
});

async function receive(fileId: string, part: string, code: string, pass: string | null, body: Buffer) {
  if (!/^PWM-[A-Z0-9-]{3,40}$/i.test(code)) throw badRequest();
  const { ip } = await clientInfo();
  await rateLimit(`artwork-part:${ip}`, 3000, 3600);
  if (body.length > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  await savePart(fileId, Number(part), body, code, pass);
}
