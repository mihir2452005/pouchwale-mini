import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireAdminPage, twoFactorRequired } from "@/server/auth";
import { PERMISSIONS, managedLogin } from "@/server/permissions";
import { Card, PageHeader } from "@/components/admin/ui";
import { ChangePasswordForm } from "@/components/admin/AuthForms";
import { TwoFactorCard } from "@/components/admin/TwoFactor";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  // reachable before two-step login is on, so an admin the site requires it of can set it up here
  const admin = await requireAdminPage(undefined, { allowWithout2fa: true });
  if (managedLogin(admin)) redirect("/admin");
  const required = twoFactorRequired() && !admin.twoFactorExempt;
  return (
    <>
      <PageHeader eyebrow="You" title={admin.name} intro={`${admin.email} · ${admin.isSuperadmin ? "Superadmin" : admin.roleName ?? "No role"}`} />
      {admin.mustChangePassword && (
        <p role="alert" className="mb-6 rounded-xl border-2 border-ink bg-yellow px-4 py-3 font-bold">
          You signed in with a starting or reset password that someone else has seen. Choose your own password below to use the admin panel.
        </p>
      )}
      {!admin.mustChangePassword && required && !admin.twoFactor && (
        <p role="alert" className="mb-6 rounded-xl border-2 border-ink bg-yellow px-4 py-3 font-bold">
          This site requires two-step login. Set it up below to use the rest of the admin panel.
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        {admin.mustChangePassword ? (
          <Card><h2 className="pw-h4 mb-4">Choose your password</h2><ChangePasswordForm /></Card>
        ) : (
          <>
            <Card><h2 className="pw-h4 mb-4">Two-step login</h2><TwoFactorCard on={admin.twoFactor} required={required} canRemove={admin.isSuperadmin} /></Card>
            <Card><h2 className="pw-h4 mb-4">Change password</h2><ChangePasswordForm /></Card>
          </>
        )}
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
