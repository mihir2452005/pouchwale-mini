import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { listTeam, roleUserCounts } from "@/server/admin-queries";
import { PERMISSIONS } from "@/server/permissions";
import { Card, PageHeader } from "@/components/admin/ui";
import { AddAdmin, AdminRow, RoleEditor } from "@/components/admin/TeamEditor";

export const metadata: Metadata = { title: "Admins & roles" };

export default async function UsersPage() {
  const admin = await requireAdminPage("users.manage");
  const [{ users, roles }, counts] = await Promise.all([listTeam(), roleUserCounts()]);
  return (
    <>
      <PageHeader eyebrow="Team" title="Admins & roles"
        intro="A role is a set of permissions. Give each admin a role; superadmins can do everything. Changes apply on the admin’s next click - no redeploy needed." />

      <h2 className="pw-h3 mb-4">Admins</h2>
      <Card className="mb-6"><h3 className="pw-h4 mb-4">Add an admin</h3><AddAdmin roles={roles} canMakeSuper={admin.isSuperadmin} /></Card>
      <ul className="grid gap-4">{users.map(u => <AdminRow key={u.id} user={u} roles={roles} me={admin.id} meSuper={admin.isSuperadmin} />)}</ul>

      <h2 className="pw-h3 mb-4 mt-12">Roles</h2>
      <div className="grid gap-6">
        {roles.map(r => <RoleEditor key={r.id} role={r} catalog={PERMISSIONS} users={counts[r.id] ?? 0} />)}
        <RoleEditor role={null} catalog={PERMISSIONS} users={0} />
      </div>
    </>
  );
}
