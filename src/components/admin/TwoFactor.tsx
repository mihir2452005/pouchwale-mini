"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor } from "@/app/admin/actions";
import { useSave } from "./useSave";

/**
 * "Two-step login" on Your account: after the password, a 6-digit code from an authenticator app on the admin's
 * phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy…). A stolen password alone can't log in.
 */
export function TwoFactorCard({ on, required, canRemove }: { on: boolean; required: boolean; canRemove: boolean }) {
  const { run, pending, Notice } = useSave();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);

  if (on) {
    return (
      <div className="grid gap-4">
        <p className="rounded-xl border-2 border-ink bg-blue-tint px-4 py-3 font-bold">On. Logging in asks for a code from your authenticator app.</p>
        {required && !canRemove ? (
          <p className="meta">This site requires two-step login. If you lose your phone, ask a superadmin to reset or remove it (Admins &amp; roles).</p>
        ) : (
          <form className="grid gap-3" onSubmit={e => { e.preventDefault(); run(() => disableTwoFactor(code), "Two-step login switched off.", () => setCode("")); }}>
            <label className="block"><span className="field-label">To switch it off, type a current code</span>
              <input className="field !py-2 tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={e => setCode(e.target.value)} required /></label>
            <button className="btn btn-outline justify-self-start" disabled={pending}>Switch off</button>
          </form>
        )}
        <Notice />
      </div>
    );
  }

  if (!setup) {
    return (
      <form className="grid gap-4" onSubmit={e => {
        e.preventDefault();
        const password = String(new FormData(e.currentTarget).get("password") ?? "");
        run(() => startTwoFactor(password), "Now add the key to your app.", r => { setSetup({ secret: r.secret, uri: r.uri }); setCode(""); });
      }}>
        <p className="text-[15px]">After your password, you’ll also type a 6-digit code from an app on your phone, so a stolen password alone can’t get in.
          Any authenticator app works: Google Authenticator, Microsoft Authenticator, 1Password or Authy.</p>
        <label><span className="field-label">Your password</span>
          <input className="field max-w-[360px]" type="password" name="password" autoComplete="current-password" required disabled={pending} /></label>
        <button className="btn btn-pink justify-self-start" disabled={pending}>Set up two-step login</button>
        <Notice />
      </form>
    );
  }

  const grouped = setup.secret.match(/.{1,4}/g)?.join(" ") ?? setup.secret;
  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => confirmTwoFactor(code), "Two-step login is on. Other devices were logged out.", () => setSetup(null)); }}>
      <ol className="grid list-decimal gap-3 pl-5 text-[15px]">
        <li>In your authenticator app, choose <b>Add account</b>, then <b>Enter a setup key</b> (or tap the link below on your phone).
          Account: <b>PouchWale Admin</b>. Key:
          <span className="mt-2 flex flex-wrap items-center gap-3">
            <code className="rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-[15px] font-bold">{grouped}</code>
            <button type="button" className="btn btn-outline !py-2" onClick={() => navigator.clipboard.writeText(setup.secret).then(() => setCopied(true))}>
              <Copy size={15} strokeWidth={2.4} aria-hidden /> {copied ? "Copied" : "Copy"}</button>
          </span>
          <a className="mt-2 inline-block font-bold underline" href={setup.uri}>Open in the authenticator app (on this phone)</a>
        </li>
        <li>Type the 6-digit code the app now shows.</li>
      </ol>
      <p className="meta">Keep this key private: anyone with it can make your codes. It is shown only now.</p>
      <label className="block"><span className="field-label">Code from the app</span>
        <input className="field !py-2 tracking-[0.3em]" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={e => setCode(e.target.value)} required autoFocus /></label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-pink" disabled={pending}>Switch on</button>
        <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setSetup(null)}>Cancel</button>
      </div>
      <Notice />
    </form>
  );
}
