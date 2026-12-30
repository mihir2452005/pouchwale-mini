"use client";

import { useId, useState } from "react";
import { Copy, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { createAdminUser, deleteAdminUser, deleteRole, resetAdminPassword, resetAdminTwoFactor, saveRole, setTwoFactorNeeded, updateAdminUser } from "@/app/admin/actions";
import { managedLogin } from "@/server/permissions";
import { useSave } from "./useSave";

type Role = { id: string; name: string; description: string; permissions: string[] };
type User = { id: string; name: string; email: string; roleId: string | null; isSuperadmin: boolean; enabled: boolean; lastLoginAt: Date | string | null; twoFactor: boolean; twoFactorExempt: boolean; getsEmails: boolean;
  /** the shop's main login: can't be deleted, disabled or lose superadmin */
  owner: boolean };
type PermCatalog = Record<string, { module: string; label: string }>;

/** Only checks artwork: superadmins look after this login (see managedLogin). */
const isManaged = (u: { isSuperadmin: boolean; roleId: string | null }, roles: Role[]) =>
  managedLogin({ isSuperadmin: u.isSuperadmin, permissions: roles.find(r => r.id === u.roleId)?.permissions ?? [] });

/** Shows a one-time password once, with a copy button. */
function OneTime({ value, who, managed }: { value: string; who: string; managed: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="rounded-xl border-2 border-ink bg-yellow p-4">
      <p className="font-extrabold">{managed ? "Password" : "One-time password"} for {who}</p>
      <p className="meta">Share it privately. It is shown only now{managed ? ". They log in with it every time; to change it, press Change password here." : ", and they must choose their own password the first time they log in."}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <code className="rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-[16px] font-bold">{value}</code>
        <button type="button" className="btn btn-outline !py-2" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true))}>
          <Copy size={15} strokeWidth={2.4} aria-hidden /> {copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

const MIN_PASSWORD = 10;
/** A password a superadmin chooses for someone, with a button to see what was typed. */
function PasswordField({ label, hint, value, onChange, required }: { label: string; hint: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        <input id={id} className="field min-w-0 flex-1" type={shown ? "text" : "password"} autoComplete="new-password" spellCheck={false} autoCapitalize="none"
          required={required} minLength={MIN_PASSWORD} maxLength={200} aria-describedby={`${id}-hint`} value={value} onChange={e => onChange(e.target.value)} />
        <button type="button" className="btn btn-outline !px-4 !py-2" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(s => !s)}>
          {shown ? <EyeOff size={17} strokeWidth={2.4} aria-hidden /> : <Eye size={17} strokeWidth={2.4} aria-hidden />}</button>
      </div>
      <span id={`${id}-hint`} className="meta mt-1.5 block">{hint}</span>
    </div>
  );
}

export function AddAdmin({ roles, canMakeSuper }: { roles: Role[]; canMakeSuper: boolean }) {
  const blank: { name: string; email: string; roleId: string | null; isSuperadmin: boolean } = { name: "", email: "", roleId: roles[0]?.id ?? null, isSuperadmin: false };
  const [v, setV] = useState(blank);
  const [own, setOwn] = useState("");
  const [pw, setPw] = useState<{ value: string; who: string; managed: boolean } | null>(null);
  const { run, pending, Notice } = useSave();
  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); setPw(null); run(() => createAdminUser(v, own), own ? "Admin added. They log in with the password you typed." : "Admin added.", r => { if (r.password) setPw({ value: r.password, who: v.email, managed: isManaged(v, roles) }); setV(blank); setOwn(""); }); }}>
      <div className="grid gap-4 md:grid-cols-2">
        <label><span className="field-label">Name</span><input className="field" required maxLength={120} value={v.name} onChange={e => setV(s => ({ ...s, name: e.target.value }))} /></label>
        <label><span className="field-label">Email</span><input className="field" type="email" required value={v.email} onChange={e => setV(s => ({ ...s, email: e.target.value }))} /></label>
        <label><span className="field-label">Role</span>
          <select className="field" value={v.roleId ?? ""} onChange={e => setV(s => ({ ...s, roleId: e.target.value || null }))}>
            <option value="">No role</option>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
        {canMakeSuper && <PasswordField label="Password (optional)" value={own} onChange={setOwn} hint={`At least ${MIN_PASSWORD} characters. Leave it empty to get a one-time password instead.`} />}
        {canMakeSuper && (
          <label className="flex items-center gap-3 self-end pb-3 font-bold">
            <input type="checkbox" className="size-5 accent-[var(--pw-pink)]" checked={v.isSuperadmin} onChange={e => setV(s => ({ ...s, isSuperadmin: e.target.checked }))} />
            Superadmin (can do everything)</label>
        )}
      </div>
      <Notice />
      {pw && <OneTime {...pw} />}
      <button className="btn btn-pink justify-self-start" disabled={pending}><Plus size={16} strokeWidth={2.6} aria-hidden /> {pending ? "Adding…" : "Add admin"}</button>
    </form>
  );
}

export function AdminRow({ user, roles, me, meSuper, siteRequires2fa }: { user: User; roles: Role[]; me: string; meSuper: boolean; siteRequires2fa: boolean }) {
  const [v, setV] = useState({ name: user.name, roleId: user.roleId, isSuperadmin: user.isSuperadmin, enabled: user.enabled });
  const [pw, setPw] = useState<string | null>(null);
  // the new password being typed; null = the form is closed
  const [own, setOwn] = useState<string | null>(null);
  const { run, pending, Notice } = useSave();
  // the site asks everyone for two-step login, and nobody removed it for this admin
  const managed = isManaged(user, roles);
  const needs2fa = siteRequires2fa && !user.twoFactorExempt && !managed;
  const dirty = v.name !== user.name || v.roleId !== user.roleId || v.isSuperadmin !== user.isSuperadmin || v.enabled !== user.enabled;
  return (
    <li className="stamp grid gap-3 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]"><p className="text-[17px] font-extrabold">{user.name}{user.id === me && <span className="meta"> (you)</span>}</p>
          <p className="meta">{user.email} · last login {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "never"}</p></div>
        <p className="flex flex-wrap gap-2">{user.owner && <span className="chip">Main login</span>}{user.isSuperadmin && <span className="chip !bg-pink !text-white">Superadmin</span>}{!user.enabled && <span className="chip !bg-white">Disabled</span>}
          <span className={`chip ${user.twoFactor ? "!bg-blue-tint" : "!bg-white"}`}>{user.twoFactor ? "Two-step login on" : needs2fa ? "Two-step login not set up yet" : "No two-step login"}</span></p>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto_auto] md:items-end">
        <label><span className="field-label">Name</span><input className="field !py-2" value={v.name} onChange={e => setV(s => ({ ...s, name: e.target.value }))} /></label>
        <label><span className="field-label">Role</span>
          <select className="field !py-2" value={v.roleId ?? ""} onChange={e => setV(s => ({ ...s, roleId: e.target.value || null }))}>
            <option value="">No role</option>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
        <label className="flex items-center gap-2 pb-2 font-bold"><input type="checkbox" className="size-5 accent-[var(--pw-pink)]" disabled={!meSuper || (user.owner && user.isSuperadmin)} checked={v.isSuperadmin} onChange={e => setV(s => ({ ...s, isSuperadmin: e.target.checked }))} />Superadmin</label>
        <label className="flex items-center gap-2 pb-2 font-bold"><input type="checkbox" className="size-5 accent-[var(--pw-pink)]" disabled={user.id === me || (user.owner && user.enabled)} checked={v.enabled} onChange={e => setV(s => ({ ...s, enabled: e.target.checked }))} />Can log in</label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-ink !py-2" disabled={!dirty || pending} onClick={() => run(() => updateAdminUser(user.id, v))}>Save</button>
        {user.id !== me && meSuper && (
          <button type="button" className="btn btn-outline !py-2" disabled={pending}
            aria-expanded={own !== null} onClick={() => { setPw(null); setOwn(o => (o === null ? "" : null)); }}>
            Change password</button>
        )}
        {user.id !== me && user.twoFactor && needs2fa && meSuper && (
          <button type="button" className="btn btn-outline !py-2" disabled={pending}
            onClick={() => { if (confirm(`Reset two-step login for ${user.email}? Do this if they lost their phone. They are logged out everywhere and must set it up again when they next log in.`)) run(() => resetAdminTwoFactor(user.id), "Two-step login reset. They set it up again when they next log in."); }}>
            Reset two-step login</button>
        )}
        {user.id !== me && meSuper && !user.twoFactorExempt && (
          <button type="button" className="btn btn-outline !py-2" disabled={pending}
            onClick={() => { if (confirm(`Remove two-step login for ${user.email}? They will log in with only their email and password, with no emailed code in a new browser either, so anyone who learns the password can get in.`)) run(() => setTwoFactorNeeded(user.id, false), "Two-step login removed for this person."); }}>
            Remove two-step login</button>
        )}
        {meSuper && user.twoFactorExempt && (
          <button type="button" className="btn btn-outline !py-2" disabled={pending}
            onClick={() => { if (confirm(`Ask ${user.email} for two-step login again?${user.twoFactor ? "" : siteRequires2fa && !managed ? " They must set it up before they can use the admin panel." : " They get a code by email when they log in with a new browser."}`)) run(() => setTwoFactorNeeded(user.id, true), "Two-step login is required for this person again."); }}>
            Require two-step login</button>
        )}
        {user.id !== me && meSuper && !user.owner && (
          <button type="button" className="btn btn-outline !py-2" disabled={pending}
            onClick={() => { if (confirm(`Delete ${user.name} (${user.email})? They are logged out at once and can't log in again. This can't be undone. To stop their login for a while, untick "Can log in" instead.${user.getsEmails ? "\n\nThey still get team emails: remove them under Team emails too." : ""}`)) run(() => deleteAdminUser(user.id), "Deleted."); }}>
            <Trash2 size={15} strokeWidth={2.4} aria-hidden /> Delete user</button>
        )}
        <Notice />
      </div>
      {own !== null && (
        <form className="grid gap-3 rounded-xl border-2 border-ink p-4" onSubmit={e => { e.preventDefault(); run(() => resetAdminPassword(user.id, own), "Password changed. They were logged out everywhere: give them the new one privately.", () => setOwn(null)); }}>
          <PasswordField label="New password" required value={own} onChange={setOwn} hint={`At least ${MIN_PASSWORD} characters. They are logged out everywhere and log in with it from then on.`} />
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink !py-2" disabled={pending}>{pending ? "Saving…" : "Save password"}</button>
            <button type="button" className="btn btn-outline !py-2" disabled={pending}
              onClick={() => { if (confirm(`Make a one-time password for ${user.email}? They are logged out everywhere${managed ? "" : " and must choose their own password when they next log in"}.`)) run(() => resetAdminPassword(user.id), "Password changed.", r => { setPw(r.password); setOwn(null); }); }}>
              Make a one-time password</button>
            <button type="button" className="btn btn-outline !py-2" disabled={pending} onClick={() => setOwn(null)}>Cancel</button>
          </div>
        </form>
      )}
      {pw && <OneTime value={pw} who={user.email} managed={managed} />}
    </li>
  );
}

/** One role with its permission checkboxes, grouped by module. `role` null = a new role. */
export function RoleEditor({ role, catalog, users }: { role: Role | null; catalog: PermCatalog; users: number }) {
  const [v, setV] = useState({ name: role?.name ?? "", description: role?.description ?? "", permissions: role?.permissions ?? [] });
  const { run, pending, Notice } = useSave();
  const modules = [...new Set(Object.values(catalog).map(p => p.module))];
  const toggle = (k: string, on: boolean) => setV(s => ({ ...s, permissions: on ? [...s.permissions, k] : s.permissions.filter(p => p !== k) }));
  const keysOf = (m: string) => Object.entries(catalog).filter(([, p]) => p.module === m).map(([k]) => k);

  return (
    <form className="stamp grid gap-4 p-5 md:p-6" onSubmit={e => { e.preventDefault(); run(() => saveRole(role?.id ?? null, v), role ? "Role saved. It applies on their next click." : "Role created.", () => { if (!role) setV({ name: "", description: "", permissions: [] }); }); }}>
      <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
        <label><span className="field-label">{role ? "Role name" : "New role name"}</span><input className="field" required maxLength={120} value={v.name} onChange={e => setV(s => ({ ...s, name: e.target.value }))} /></label>
        <label><span className="field-label">What it is for</span><input className="field" maxLength={300} value={v.description} onChange={e => setV(s => ({ ...s, description: e.target.value }))} /></label>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {modules.map(m => {
          const keys = keysOf(m);
          const all = keys.every(k => v.permissions.includes(k));
          return (
            <fieldset key={m} className="rounded-xl border-2 border-ink p-4">
              <legend className="px-1 text-[12px] font-extrabold uppercase tracking-[0.05em]">{m}</legend>
              <label className="mb-2 flex items-center gap-2 text-[13px] font-extrabold"><input type="checkbox" className="size-4 accent-[var(--pw-pink)]" checked={all}
                onChange={e => setV(s => ({ ...s, permissions: e.target.checked ? [...new Set([...s.permissions, ...keys])] : s.permissions.filter(p => !keys.includes(p)) }))} />All of {m}</label>
              {keys.map(k => (
                <label key={k} className="flex items-start gap-2 py-1 text-[14px] font-semibold">
                  <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--pw-pink)]" checked={v.permissions.includes(k)} onChange={e => toggle(k, e.target.checked)} />{catalog[k].label}</label>
              ))}
            </fieldset>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : role ? "Save role" : "Create role"}</button>
        {role && (
          <button type="button" className="btn btn-outline" disabled={pending || users > 0} title={users ? "Give its admins another role first" : undefined}
            onClick={() => { if (confirm(`Delete the role “${role.name}”?`)) run(() => deleteRole(role.id), "Role deleted."); }}>Delete role</button>
        )}
        {role && <span className="meta">{users} admin{users === 1 ? "" : "s"} with this role</span>}
        <Notice />
      </div>
    </form>
  );
}
