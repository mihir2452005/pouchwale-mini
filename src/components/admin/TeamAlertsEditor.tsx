"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveTeamAlertSettings, testTeamAlert } from "@/app/admin/actions";
import { ALERTS, ALERT_KINDS, detailsIn, fillAlert, messageProblem, metaText, type AlertKind, type AlertSetting, type AlertSettings } from "@/lib/team-alerts";
import { useSave } from "./useSave";

/** Same settings? (Saved ones come back with trimmed text and their keys in another order.) */
const same = (a: AlertSetting, b: AlertSetting) => a.on === b.on && a.message.trim() === b.message.trim() && a.template === b.template && a.language === b.language
  && a.people.map(p => `${p.name.trim()}|${p.mobile}`).join() === b.people.map(p => `${p.name.trim()}|${p.mobile}`).join();

/** Admin → Team alerts: for new orders and for artwork, the numbers that get a WhatsApp message and what it says. */
export function TeamAlertsForm({ initial, ready, emails, canEditEmails }: {
  initial: AlertSettings; ready: boolean; emails: Record<AlertKind, string[] | null>; canEditEmails: boolean;
}) {
  const [alerts, setAlerts] = useState(initial);
  const save = useSave();
  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); save.run(() => saveTeamAlertSettings(alerts)); }}>
      {!ready && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          WhatsApp isn&rsquo;t connected yet, so no alert can go out. Add the Phone number ID and access token in{" "}
          <Link className="link-line" href="/admin/updates">Customer updates</Link>. You can fill in this page before that.
        </p>
      )}
      {ALERT_KINDS.map(k => (
        <AlertCard key={k} kind={k} a={alerts[k]} saved={initial[k]} ready={ready} emails={emails[k]} canEditEmails={canEditEmails}
          set={patch => setAlerts(all => ({ ...all, [k]: { ...all[k], ...patch } }))} />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-pink" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button>
        <save.Notice />
      </div>
    </form>
  );
}

function AlertCard({ kind, a, saved, set, ready, emails, canEditEmails }: {
  kind: AlertKind; a: AlertSetting; saved: AlertSetting; set: (patch: Partial<AlertSetting>) => void; ready: boolean; emails: string[] | null; canEditEmails: boolean;
}) {
  const { label, when, details } = ALERTS[kind];
  const box = useRef<HTMLTextAreaElement>(null);
  const test = useSave();
  const [copied, setCopied] = useState("");
  const [testTo, setTestTo] = useState("");
  const problem = messageProblem(kind, a.message);
  const samples = Object.fromEntries(Object.entries(details).map(([k, d]) => [k, d.sample]));
  const changed = !same(a, saved);
  const setPerson = (i: number, patch: Partial<AlertSetting["people"][number]>) => set({ people: a.people.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  /** Puts {detail} where the cursor is. */
  const insert = (key: string) => {
    const el = box.current, text = `{${key}}`;
    const from = el?.selectionStart ?? a.message.length, to = el?.selectionEnd ?? from;
    set({ message: a.message.slice(0, from) + text + a.message.slice(to) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length); });
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(metaText(a.message)); setCopied("Copied."); } catch { setCopied("Couldn’t copy. Select the text and copy it."); }
  };

  return (
    <section className="stamp grid gap-5 p-5 md:p-6" aria-label={label}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="pw-h4">{label}</h2>
          <label className="flex items-center gap-2 font-bold">
            <input type="checkbox" className="size-5 accent-[var(--pw-pink)]" checked={a.on} onChange={e => set({ on: e.target.checked })} />Send on WhatsApp
          </label>
        </div>
        <p className="meta mt-1">{when}</p>
      </div>

      <div className="grid gap-2">
        <h3 className="field-label">Who gets it</h3>
        {a.people.map((p, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className="field w-full sm:!w-[220px]" aria-label={`${label}, person ${i + 1}: name`} placeholder="Name, e.g. Designer" maxLength={60} value={p.name} onChange={e => setPerson(i, { name: e.target.value })} />
            <input className="field min-w-0 flex-1 sm:!w-[200px] sm:flex-none" aria-label={`${label}, person ${i + 1}: mobile number`} inputMode="numeric" placeholder="10-digit mobile" value={p.mobile}
              onChange={e => { const d = e.target.value.replace(/\D/g, ""); setPerson(i, { mobile: (d.length > 10 ? d.replace(/^(91|0)/, "") : d).slice(0, 10) }); }} />
            <button type="button" className="btn btn-outline shrink-0 !px-3" aria-label={`Remove ${p.name || p.mobile || `person ${i + 1}`}`} onClick={() => set({ people: a.people.filter((_, j) => j !== i) })}>
              <Trash2 size={18} aria-hidden />
            </button>
          </div>
        ))}
        {a.people.length < 10 && (
          <button type="button" className="btn btn-outline justify-self-start" onClick={() => set({ people: [...a.people, { name: "", mobile: "" }] })}><Plus size={18} aria-hidden />Add a number</button>
        )}
        <p className="meta">
          {emails ? <>Email also goes to {emails.join(", ")}.</> : <>No email is sent for this now.</>}
          {canEditEmails && <> <Link className="link-line font-bold" href="/admin/integrations">Change the email</Link></>}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 content-start gap-2">
          <label className="grid gap-1"><span className="field-label">What it says</span>
            <textarea ref={box} className="field min-h-[290px] !text-[15px]" value={a.message} onChange={e => set({ message: e.target.value })} aria-invalid={!!problem} /></label>
          {problem && <p role="alert" className="text-[14px] font-bold">{problem}</p>}
          <p className="field-label">Add a detail</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(details).map(([k, d]) => (
              <button key={k} type="button" className="rounded-full border-2 border-ink bg-white px-3 py-1 text-[14px] font-bold hover:bg-yellow-tint" onClick={() => insert(k)}>{d.label}</button>
            ))}
          </div>
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <span className="field-label">How it looks (sample order)</span>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl border-2 border-ink bg-blue-tint p-4 text-[15px]">{fillAlert(a.message, samples)}</p>
        </div>
      </div>

      <details className="rounded-xl border-2 border-ink bg-white p-4" open={!saved.on}>
        <summary className="cursor-pointer font-bold">Template in Meta (needed once, and after you change the wording)</summary>
        <div className="mt-3 grid gap-4">
          <p className="meta">WhatsApp only sends messages Meta has approved. In WhatsApp Manager → Message templates, create a <b>Utility</b> template with this name, language and text, and wait for “Active”.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1"><span className="field-label">Template name</span>
              <input className="field font-mono" autoComplete="off" spellCheck={false} value={a.template} onChange={e => set({ template: e.target.value.trim().toLowerCase() })} /></label>
            <label className="grid gap-1"><span className="field-label">Language code</span>
              <input className="field font-mono" autoComplete="off" spellCheck={false} value={a.language} onChange={e => set({ language: e.target.value.trim() })} />
              <span className="meta">English is en. It must match Meta.</span></label>
          </div>
          <div className="grid gap-2">
            <span className="field-label">Text to paste in Meta</span>
            <pre className="select-all whitespace-pre-wrap break-words rounded-xl border-2 border-ink bg-yellow-tint p-3 font-mono text-[14px]">{metaText(a.message)}</pre>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-outline" onClick={copy}>Copy the text</button>
              <span role="status" className="meta">{copied}</span>
            </div>
          </div>
          <div>
            <span className="field-label">Samples Meta asks for</span>
            <ul className="mt-1 grid gap-1 text-[14px]">
              {detailsIn(a.message).map((k, i) => <li key={i} className="break-words"><code className="font-bold">{`{{${i + 1}}}`}</code> {details[k] ? `${details[k].label}: ${details[k].sample}` : `{${k}}`}</li>)}
            </ul>
          </div>
        </div>
      </details>

      {metaText(a.message) !== metaText(saved.message) || detailsIn(a.message).join() !== detailsIn(saved.message).join() ? (
        <p className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[14px] font-bold">
          You changed the wording. Make a new template in Meta with the new text, and save here with its name once it is active. Until then, alerts can fail or show details in the wrong place.
        </p>
      ) : null}

      <div className="grid gap-2 border-t-2 border-ink pt-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1"><span className="field-label">Test it on your WhatsApp</span>
            <input className="field !w-[200px]" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={testTo} onChange={e => setTestTo(e.target.value.replace(/\D/g, ""))} /></label>
          <button type="button" className="btn btn-outline" disabled={test.pending || !ready || changed || testTo.length !== 10}
            onClick={() => test.run(() => testTeamAlert(kind, testTo), "")}>{test.pending ? "Sending…" : "Send a test"}</button>
        </div>
        {changed && <p className="meta">Save your changes first, then test.</p>}
        <test.Notice />
      </div>
    </section>
  );
}
