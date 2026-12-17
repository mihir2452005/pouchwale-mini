import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { PERMISSIONS } from "@/server/permissions";
import { Card, PageHeader } from "@/components/admin/ui";
import { ChangePasswordForm } from "@/components/admin/AuthForms";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const admin = await requireAdminPage();
  return (
    <>
      <PageHeader eyebrow="You" title={admin.name} intro={`${admin.email} · ${admin.isSuperadmin ? "Superadmin" : admin.roleName ?? "No role"}`} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card><h2 className="pw-h4 mb-4">Change password</h2><ChangePasswordForm /></Card>
        <Card>
          <h2 className="pw-h4">What you can do</h2>
          <ul className="mt-4 grid gap-1.5 text-[15px] font-semibold">
            {admin.permissions.map(p => <li key={p} className="flex gap-2"><span aria-hidden className="text-pink-shade">•</span>{PERMISSIONS[p].label}</li>)}
          </ul>
        </Card>
      </div>
    </>
  );
}
