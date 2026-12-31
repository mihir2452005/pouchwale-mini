"use client";

import { useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { createApiKey, revokeApiKey } from "@/app/admin/actions";
import { useSave } from "./useSave";

export function NewKey({ scopes, days }: { scopes: Record<string, string>; days: number }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { run, pending, Notice } = useSave();
  return (
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); setKey(null); setCopied(false); run(() => createApiKey({ name, scopes: picked }), "Key created.", r => { setKey(r.key); setName(""); setPicked([]); }); }}>
      <label><span className="field-label">Who or what uses it</span><input className="field" required maxLength={120} placeholder="For example: Sales dashboard" value={name} onChange={e => setName(e.target.value)} /></label>
      <fieldset>
        <legend className="field-label">It can read</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(scopes).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 rounded-xl border-2 border-ink bg-white px-3 py-2 text-[14px] font-semibold">
              <input type="checkbox" className="size-4 accent-[var(--pw-pink)]" checked={picked.includes(k)}
                onChange={e => setPicked(p => e.target.checked ? [...p, k] : p.filter(x => x !== k))} />{label}<code className="meta ml-auto">{k}</code></label>
          ))}
        </div>
      </fieldset>
      <p className="meta">A key works for {days} days. After that the app using it gets no data until it has a new key.</p>
      <Notice />
      {key && (
        <div role="status" className="rounded-xl border-2 border-ink bg-yellow p-4">
          <p className="font-extrabold">Copy this key now - it is shown only once.</p>
          <p className="meta">Send it as a header: <code>Authorization: Bearer {key.slice(0, 10)}…</code></p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="break-all rounded-lg border-2 border-ink bg-white px-3 py-1.5 text-[14px] font-bold">{key}</code>
            <button type="button" className="btn btn-outline !py-2" onClick={() => navigator.clipboard.writeText(key).then(() => setCopied(true))}>
              <Copy size={15} strokeWidth={2.4} aria-hidden /> {copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
      <button className="btn btn-pink justify-self-start" disabled={pending}><KeyRound size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Creating…" : "Create key"}</button>
    </form>
  );
}

export function RevokeKey({ id, name }: { id: string; name: string }) {
  const { run, pending, Notice } = useSave();
  return (
    <div className="grid justify-items-start gap-2">
      <button type="button" className="btn btn-outline !py-1.5 text-[12px]" disabled={pending}
        onClick={() => { if (confirm(`Revoke the key “${name}”? Anything using it stops working straight away.`)) run(() => revokeApiKey(id), "Revoked."); }}>Revoke</button>
      <Notice />
    </div>
  );
}
