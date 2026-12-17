"use client";

import { useActionState } from "react";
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
  return (
    <form action={action} className="grid gap-5">
      <Error state={state} />
      <Field name="email" label="Email" type="email" autoComplete="username" />
      <Field name="password" label="Password" type="password" autoComplete="current-password" />
      <button className="btn btn-pink btn-pop mt-2" disabled={pending}>{pending ? "Logging in…" : "Log in"}</button>
    </form>
  );
}

export function SetupForm() {
  const [state, action, pending] = useActionState(setupFirstAdmin, null);
  return (
    <form action={action} className="grid gap-5">
      <Error state={state} />
      <Field name="name" label="Your name" autoComplete="name" />
      <Field name="email" label="Email" type="email" autoComplete="username" />
      <Field name="password" label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. A short sentence works well." />
      <Field name="confirm" label="Password again" type="password" autoComplete="new-password" />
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
