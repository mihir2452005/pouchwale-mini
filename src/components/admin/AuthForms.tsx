"use client";

import { useActionState, useState } from "react";
import { CircleAlert } from "lucide-react";
import { changeOwnPassword, login, setupFirstAdmin, type Result } from "@/app/admin/actions";

function Error({ state }: { state: Result | null }) {
  if (!state || state.ok) return null;
  return (
    <p role="alert" className="flex items-center gap-2 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">
      <CircleAlert size={18} strokeWidth={2.6} aria-hidden className="shrink-0" />{state.error}
    </p>
  );
}

const Field = ({ name, label, type = "text", autoComplete, hint }: { name: string; label: string; type?: string; autoComplete?: string; hint?: string }) => (
  <label className="block">
    <span className="field-label">{label}</span>
    <input className="field" name={name} type={type} autoComplete={autoComplete} required />
    {hint && <span className="meta mt-1.5 block">{hint}</span>}
  </label>
);

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  // kept in state: a form resets its fields after each submit, and the code step sends email and password again
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const needCode = Boolean(state && !state.ok && "needCode" in state);
  return (
    <form action={action} className="grid gap-5">
      <Error state={state} />
      <label className="block">
        <span className="field-label">Email</span>
        <input className="field" name="email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} readOnly={needCode} />
      </label>
      <label className="block">
        <span className="field-label">Password</span>
        <input className="field" name="password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} readOnly={needCode} />
      </label>
      {needCode && (
        <label className="block">
          <span className="field-label">Code from your authenticator app</span>
          <input className="field tracking-[0.3em]" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
          <span className="meta mt-1.5 block">The 6-digit code for PouchWale Admin. It changes every 30 seconds.</span>
        </label>
      )}
      <button className="btn btn-pink btn-pop mt-2" disabled={pending}>{pending ? "Logging in…" : needCode ? "Check the code" : "Log in"}</button>
    </form>
  );
}

export function SetupForm({ token }: { token?: "setup" | "recovery" }) {
  const [state, action, pending] = useActionState(setupFirstAdmin, null);
  return (
    <form action={action} className="grid gap-5">
      <Error state={state} />
      <Field name="name" label="Your name" autoComplete="name" />
      <Field name="email" label="Email" type="email" autoComplete="username" />
      <Field name="password" label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. A short sentence works well." />
      <Field name="confirm" label="Password again" type="password" autoComplete="new-password" />
      {token && <Field name="token" label={token === "recovery" ? "Recovery token" : "Setup token"} type="password" autoComplete="off"
        hint={`The value of ${token === "recovery" ? "ADMIN_RECOVERY_TOKEN" : "ADMIN_SETUP_TOKEN"} in the hosting settings (Render → Environment).`} />}
      <button className="btn btn-pink btn-pop mt-2" disabled={pending}>{pending ? "Creating…" : "Create the admin account"}</button>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changeOwnPassword, null);
  return (
    <form action={action} className="grid gap-5">
      <Error state={state} />
      {state?.ok && <p role="status" className="rounded-xl border-2 border-ink bg-blue-tint px-4 py-3 font-bold">Password changed. Other devices were logged out.</p>}
      <Field name="current" label="Current password" type="password" autoComplete="current-password" />
      <Field name="password" label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." />
      <Field name="confirm" label="New password again" type="password" autoComplete="new-password" />
      <button className="btn btn-pink justify-self-start" disabled={pending}>{pending ? "Saving…" : "Change password"}</button>
    </form>
  );
}
