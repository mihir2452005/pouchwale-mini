import type { Metadata } from "next";
import { isOwner, requireAdminPage, twoFactorRequired } from "@/server/auth";
import { getTeamEmails } from "@/server/integrations";
import { listTeam, roleUserCounts } from "@/server/admin-queries";
import { PERMISSIONS } from "@/server/permissions";
import { Card, PageHeader } from "@/components/admin/ui";
import { AddAdmin, AdminRow, RoleEditor } from "@/components/admin/TeamEditor";

export const metadata: Metadata = { title: "Admins & roles" };

export default async function UsersPage() {
  const admin = await requireAdminPage("users.manage");
  const [{ users, roles }, counts, { people }] = await Promise.all([listTeam(), roleUserCounts(), getTeamEmails()]);
  const getsEmails = (email: string) => people.some(p => p.gets.length > 0 && p.email.toLowerCase() === email.toLowerCase());
  return (
    <>
      <PageHeader eyebrow="Team" title="Admins & roles"
        intro="A role is a set of ticks. Give each admin a role, or tick what one person can do under their name; superadmins can do everything. Changes apply on the admin’s next click - no redeploy needed." />

      <h2 className="pw-h3 mb-4">Admins</h2>
      <Card className="mb-6"><h3 className="pw-h4 mb-4">Add an admin</h3><AddAdmin roles={roles} catalog={PERMISSIONS} canMakeSuper={admin.isSuperadmin} /></Card>
      <ul className="grid gap-4">{users.map(u => <AdminRow key={u.id} user={{ ...u, getsEmails: getsEmails(u.email), owner: isOwner(u.email) }} roles={roles} catalog={PERMISSIONS} me={admin.id} meSuper={admin.isSuperadmin} siteRequires2fa={twoFactorRequired()} />)}</ul>

      <h2 className="pw-h3 mb-1 mt-12">Roles</h2>
      <p className="meta mb-4">Press a role to open it and change its ticks.</p>
      <div className="grid gap-3">
        {roles.map(r => <RoleEditor key={r.id} role={r} catalog={PERMISSIONS} users={counts[r.id]?.n ?? 0} own={counts[r.id]?.own ?? 0} />)}
        <RoleEditor role={null} catalog={PERMISSIONS} users={0} own={0} />
      </div>
    </>
  );
}
