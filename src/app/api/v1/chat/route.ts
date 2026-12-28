import { connection } from "next/server";
import { bridged } from "@/server/bridge";
import { CustomerLook, customerChat } from "@/server/chat";
import { hasDatabase } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import { json, readBodyLimited, route } from "@/server/http";
import { viaV1 } from "@/server/v1-client";
import type { ChatView } from "@/lib/chat";

/**
 * POST /api/v1/chat - an open chat box in Your orders asks for new messages and says what it has shown. A route and not
 * a Server Action, because those wait for each other: a slow answer here must not hold up an approval or a payment.
 */
export const POST = route(async req => {
  await connection();
  if (req.headers.get("sec-fetch-site") === "cross-site") throw forbidden();
  const look = CustomerLook.parse(JSON.parse((await readBodyLimited(req, 1000)).toString("utf8") || "{}"));
  if (!hasDatabase() && !bridged()) throw notFound();
  const chat = hasDatabase() ? await customerChat(look) : await viaV1<ChatView | null>("customerChat", [look], { setCookie: false, timeoutMs: 12_000 });
  if (!chat) throw forbidden();
  return json({ chat });
});
