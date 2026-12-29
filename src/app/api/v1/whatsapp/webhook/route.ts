import { connection } from "next/server";
import { json, readUpTo, route } from "@/server/http";
import { log } from "@/server/errors";
import { applyStatusReports, verifyWebhook, webhookSignatureOk } from "@/server/whatsapp";

/**
 * Meta's WhatsApp webhook (Admin → Customer updates shows this address and the verify token to type in Meta → WhatsApp →
 * Configuration → Webhook). GET: Meta's one-time check. POST: delivery reports (sent, delivered, read, failed), each
 * signed with the app secret (X-Hub-Signature-256); unsigned or wrongly signed calls are refused.
 */
export const GET = route(async req => {
  await connection();
  const u = new URL(req.url);
  if (!(await verifyWebhook(u.searchParams.get("hub.mode"), u.searchParams.get("hub.verify_token")))) {
    return json({ error: { code: "forbidden", message: "Verify token does not match." } }, { status: 403 });
  }
  return new Response(u.searchParams.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
});

export const POST = route(async req => {
  await connection();
  const raw = (await readUpTo(req, 4 * 1024 * 1024, "Message too big.")).toString("utf8"); // the signature is over these exact bytes
  if (!(await webhookSignatureOk(raw, req.headers.get("x-hub-signature-256")))) {
    log("warn", "whatsapp webhook: bad or missing signature (is the app secret saved in Admin → Customer updates?)");
    return json({ error: { code: "bad_signature", message: "Signature check failed." } }, { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return json({ error: { code: "bad_json", message: "Body is not JSON." } }, { status: 400 }); }
  const updated = await applyStatusReports(body);
  return json({ ok: true, updated });
});
