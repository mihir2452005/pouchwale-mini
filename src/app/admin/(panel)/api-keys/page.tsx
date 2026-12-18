import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { listApiKeys } from "@/server/admin-queries";
import { API_SCOPES } from "@/server/permissions";
import { Card, PageHeader, Table, fmtDateTime } from "@/components/admin/ui";
import { NewKey, RevokeKey } from "@/components/admin/ApiKeys";

export const metadata: Metadata = { title: "API keys" };

export default async function ApiKeysPage() {
  await requireAdminPage("apikeys.manage");
  const keys = await listApiKeys();
  return (
    <>
      <PageHeader eyebrow="Connections" title="API keys"
        intro={<>Read-only keys for other apps and pages that show Pouchwale Mini data. Every endpoint is described at <a className="link-line font-bold" href="/api/v1/openapi.json" target="_blank">/api/v1/openapi.json</a>. Products, sizes and website text are public and need no key.</>} />
      <Card className="mb-6"><h2 className="pw-h4 mb-4">New key</h2><NewKey scopes={API_SCOPES} /></Card>
      {keys.length > 0 && (
        <Table head={["Name", "Key starts with", "Can read", "Last used", "Created", ""]}>
          {keys.map(k => (
            <tr key={k.id} className={k.revokedAt ? "opacity-60" : ""}>
              <td className="font-extrabold">{k.name}{k.revokedAt && <span className="meta block">Revoked {fmtDateTime(k.revokedAt)}</span>}</td>
              <td><code>{k.prefix}…</code></td>
              <td className="text-[14px]">{k.scopes.join(", ")}</td>
              <td className="whitespace-nowrap">{fmtDateTime(k.lastUsedAt)}</td>
              <td className="whitespace-nowrap">{fmtDateTime(k.createdAt)}</td>
              <td>{!k.revokedAt && <RevokeKey id={k.id} name={k.name} />}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
