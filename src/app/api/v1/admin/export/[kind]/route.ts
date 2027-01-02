import { createReadStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { cleanText } from "@/lib/params";
import { buildExport, EXPORT_KINDS, type ExportKind } from "@/server/export";
import { logPeriod, periodStart } from "@/lib/customer-logs";
import { logParamsFor } from "@/server/customer-logs";
import { listParamsFrom } from "@/server/queries";
import { audit } from "@/server/audit";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { resolveCaller, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import type { Permission } from "@/server/permissions";

const NEEDS: Record<ExportKind, Permission> = { customers: "customers.view", orders: "orders.view", leads: "leads.view", payments: "orders.view", logs: "customers.view" };

/**
 * GET /api/v1/admin/export/:kind.xlsx (customers | orders | leads | payments | logs) — Excel download for logged-in admins with
 * "Download Excel files" plus access to that list. Takes the same ?q ?status ?from ?to filters as the screen.
 */
export const GET = route<{ params: Promise<{ kind: string }> }>(async (req, { params }) => {
  const kind = (await params).kind.replace(/\.xlsx$/, "") as ExportKind;
  if (!EXPORT_KINDS.includes(kind)) throw notFound();
  const caller = await resolveCaller(req);
  if (caller.kind !== "admin") throw unauthorized();
  const { admin } = caller;
  if (!admin.permissions.includes("export.download") || !admin.permissions.includes(NEEDS[kind])) throw forbidden();
  await rateLimit(`export:${admin.id}`, 20, 600);

  const url = new URL(req.url);
  const filters = { ...listParamsFrom(k => url.searchParams.get(k)), ...logParamsFor(admin), did: url.searchParams.get("did") ?? undefined };
  if (kind === "logs") filters.from = periodStart(logPeriod(url.searchParams.get("days") ?? undefined, filters.q));
  await audit(admin, `export.${kind}`, undefined, undefined, { filters: Object.fromEntries([...url.searchParams].map(([k, v]) => [cleanText(k), cleanText(v)])) });
  const file = await buildExport(kind, filters);

  const stamp = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const { size } = await stat(file);
  const body = createReadStream(file);
  body.once("close", () => void rm(file, { force: true }).catch(() => {})); // sent, or the download was stopped
  return new Response(Readable.toWeb(body) as ReadableStream, {
    headers: {
      "content-length": String(size),
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="pouchwale-mini-${kind}-${stamp}.xlsx"`,
      "cache-control": "no-store",
    },
  });
});
