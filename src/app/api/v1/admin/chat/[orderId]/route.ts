import { blockedFor2fa, getAdmin } from "@/server/auth";
import { teamChat } from "@/server/chat";
import { forbidden, unauthorized } from "@/server/errors";
import { json, readBodyLimited, route } from "@/server/http";

/** POST /api/v1/admin/chat/:orderId - new messages of an order's chat, for its designer and the artwork manager. */
export const POST = route<{ params: Promise<{ orderId: string }> }>(async (req, { params }) => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  if (req.headers.get("sec-fetch-site") === "cross-site") throw forbidden();
  const look = JSON.parse((await readBodyLimited(req, 1000)).toString("utf8") || "{}");
  return json({ chat: await teamChat((await params).orderId, look, admin) });
});
