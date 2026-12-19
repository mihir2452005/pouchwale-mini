import { badRequest, forbidden, notFound } from "@/server/errors";
import { route, json } from "@/server/http";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { PART_BYTES, savePart } from "@/server/artwork";
import { bridgeAuthOk, bridged, runBridged } from "@/server/bridge";
import { forwardArtworkPart } from "@/server/v1-client";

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
  if (Number(req.headers.get("content-length")) > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  // the live website keeps no files: the piece goes on to v1 (see src/server/bridge.ts)
  if (bridged()) return forwardArtworkPart(`/api/v1/artwork/${fileId}/${part}`, req, PART_BYTES);
  // on v1, a piece forwarded by the live website carries the visitor's details
  if (bridgeAuthOk(req.headers)) return runBridged(req.headers, () => receive(req, fileId, part));
  return receive(req, fileId, part);
});

async function receive(req: Request, fileId: string, part: string) {
  const code = req.headers.get("x-order") ?? "";
  if (!/^PWM-[A-Z0-9-]{3,40}$/i.test(code)) throw badRequest();
  const { ip } = await clientInfo();
  await rateLimit(`artwork-part:${ip}`, 3000, 3600);
  const declared = Number(req.headers.get("content-length"));
  if (declared > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length > PART_BYTES) throw badRequest("Each piece is at most 4 MB.");
  await savePart(fileId, Number(part), body, code, req.headers.get("x-artwork-pass"));
  return json({ ok: true });
}
