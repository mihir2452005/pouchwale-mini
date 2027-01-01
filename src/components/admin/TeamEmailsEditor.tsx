"use client";

import Link from "next/link";
import { useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveTeamEmailSettings, testTeamEmail } from "@/app/admin/actions";
import {
  TEAM_EMAILS, TEAM_EVENTS, TEAM_EVENT_LABEL, WORDED, fillWording, samplesFor, wordingProblem,
  type TeamEvent, type TeamPerson, type Worded, type Wording,
} from "@/lib/team-emails";
import { useForm } from "./useForm";
import { useSave } from "./useSave";

type View = { people: TeamPerson[]; wording: Record<Worded, Wording>; enabled: boolean; ready: boolean };

const ADD: { label: string; person: TeamPerson }[] = [
  { label: "Add a designer", person: { name: "Designer", email: "", gets: ["design"] } },
  { label: "Add an artwork manager", person: { name: "Artwork manager", email: "", gets: ["orders", "artwork"] } },
  { label: "Add operations", person: { name: "Operations", email: "", gets: ["po", "dispatch"] } },
  { label: "Add sales", person: { name: "Sales team", email: "", gets: ["orders", "sampleKit", "callback"] } },
  { label: "Add an accountant", person: { name: "Accountant", email: "", gets: ["invoices", "payments"] } },
  { label: "Add someone else", person: { name: "", email: "", gets: ["orders"] } },
];

const keyOf = (people: TeamPerson[], wording: View["wording"]) => JSON.stringify([
  people.map(p => [p.name.trim(), p.email.trim().toLowerCase(), TEAM_EVENTS.filter(k => p.gets.includes(k))]),
  WORDED.map(k => [wording[k].subject.trim(), wording[k].text.trim()]),
]);

/** Admin → Team emails: one list of people with a tick for each kind of email, and the wording below it. */
export function TeamEmailsForm({ initial }: { initial: View }) {
  const { v, setV, was, saved } = useForm({ people: initial.people, wording: initial.wording });
  const { people, wording } = v;
  const setPeople = (f: (all: TeamPerson[]) => TeamPerson[]) => setV(o => ({ ...o, people: f(o.people) }));
  const setWording = (f: (all: View["wording"]) => View["wording"]) => setV(o => ({ ...o, wording: f(o.wording) }));
  const save = useSave();
  const changed = keyOf(people, wording) !== keyOf(initial.people, initial.wording);
  const setPerson = (i: number, patch: Partial<TeamPerson>) => setPeople(all => all.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const tick = (i: number, k: TeamEvent, on: boolean) => setPerson(i, { gets: on ? [...people[i].gets, k] : people[i].gets.filter(x => x !== k) });

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); save.run(() => saveTeamEmailSettings(v, was), "Saved.", () => saved(v)); }}>
      {!(initial.enabled && initial.ready) && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          {initial.ready ? "Team emails are switched off, so nobody gets anything yet. Switch them on in " : "The sending mailbox isn’t set up yet, so nobody gets anything. Set it up in "}
          <Link className="link-line" href="/admin/integrations">Payments, OTP &amp; email</Link>. You can fill in this page before that.
        </p>
      )}

      <section className="stamp grid gap-4 p-5 md:p-6">
        <h2 className="pw-h4">Who gets which email</h2>
        {!people.length && <p className="meta">Nobody yet. Add your first person below.</p>}
        <ul className="grid gap-3">
          {people.map((p, i) => (
            <li key={i} className="grid gap-3 rounded-xl border-2 border-ink bg-white p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input className="field w-full sm:!w-[200px]" aria-label={`Person ${i + 1}: name`} placeholder="Name" maxLength={60} value={p.name} onChange={e => setPerson(i, { name: e.target.value })} />
                <input className="field min-w-0 flex-1" type="email" aria-label={`Person ${i + 1}: email address`} placeholder="name@pouchwale.com" autoComplete="off" spellCheck={false} maxLength={200}
                  value={p.email} onChange={e => setPerson(i, { email: e.target.value })} />
                <button type="button" className="btn btn-outline shrink-0 !px-3" aria-label={`Remove ${p.name || p.email || `person ${i + 1}`}`} onClick={() => setPeople(all => all.filter((_, j) => j !== i))}>
                  <Trash2 size={18} aria-hidden />
                </button>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={`What ${p.name || p.email || `person ${i + 1}`} gets`}>
                {TEAM_EVENTS.map(k => (
                  <label key={k} className="flex items-center gap-2 font-bold">
                    <input type="checkbox" className="size-5 accent-[var(--pw-pink)]" checked={p.gets.includes(k)} onChange={e => tick(i, k, e.target.checked)} />{TEAM_EVENT_LABEL[k]}
                  </label>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {people.length < 20 && (
          <div className="flex flex-wrap gap-2">
            {ADD.map(a => (
              <button key={a.label} type="button" className="btn btn-outline" onClick={() => setPeople(all => [...all, { ...a.person }])}><Plus size={18} aria-hidden />{a.label}</button>
            ))}
          </div>
        )}
      </section>

      <section className="stamp grid gap-4 p-5 md:p-6">
        <h2 className="pw-h4">What the emails say</h2>
        {WORDED.map(k => (
          <WordingCard key={k} kind={k} w={wording[k]} set={w => setWording(all => ({ ...all, [k]: w }))} canTest={initial.ready && !changed}
            to={initial.people.filter(p => p.gets.includes(k)).map(p => p.email)} />
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-pink" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button>
        {changed && !save.pending && <span className="meta">You have changes that are not saved.</span>}
        <save.Notice />
      </div>
    </form>
  );
}

function WordingCard({ kind, w, set, canTest, to }: { kind: Worded; w: Wording; set: (w: Wording) => void; canTest: boolean; to: string[] }) {
  const { label, when, details, wording: original } = TEAM_EMAILS[kind];
  const box = useRef<HTMLTextAreaElement>(null);
  const test = useSave();
  const problem = wordingProblem(kind, w);
  const shown = fillWording(w, samplesFor(kind));

  /** Puts {detail} where the cursor is in the email. */
  const insert = (key: string) => {
    const el = box.current, text = `{${key}}`;
    const from = el?.selectionStart ?? w.text.length, end = el?.selectionEnd ?? from;
    set({ ...w, text: w.text.slice(0, from) + text + w.text.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length); });
  };

  return (
    <details className="rounded-xl border-2 border-ink bg-white p-4">
      <summary className="cursor-pointer font-bold">{label}<span className="meta ml-2 font-normal">{when}</span></summary>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 content-start gap-3">
          <label className="grid gap-1"><span className="field-label">Subject</span>
            <input className="field" maxLength={200} value={w.subject} onChange={e => set({ ...w, subject: e.target.value })} /></label>
          <label className="grid gap-1"><span className="field-label">Email</span>
            <textarea ref={box} className="field min-h-[320px] md:!text-[15px]" maxLength={5000} value={w.text} onChange={e => set({ ...w, text: e.target.value })} /></label>
          {problem && <p role="alert" className="text-[14px] font-bold">{problem}</p>}
          <p className="field-label">Add a detail</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(details).map(([k, d]) => (
              <button key={k} type="button" className="rounded-full border-2 border-ink bg-white px-3 py-1 text-[14px] font-bold hover:bg-yellow-tint" onClick={() => insert(k)}>{d.label}</button>
            ))}
          </div>
          <button type="button" className="link-line justify-self-start font-bold" onClick={() => set(original)}>Put back the original wording</button>
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <span className="field-label">How it looks (sample details)</span>
          <div className="rounded-xl border-2 border-ink bg-blue-tint p-4 text-[15px] [overflow-wrap:anywhere]">
            <p className="border-b-2 border-ink pb-2 font-bold">{shown.subject}</p>
            <p className="mt-3 whitespace-pre-wrap">{shown.text}</p>
          </div>
          <div className="mt-3 grid gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-outline" disabled={!canTest || !to.length || test.pending} onClick={() => test.run(() => testTeamEmail(kind), "")}>{test.pending ? "Sending…" : "Send this sample"}</button>
              <test.Notice />
            </div>
            <span className="meta">{to.length ? `Goes to ${to.join(", ")}. Save your changes first.` : "Tick this email for someone and save first."}</span>
          </div>
        </div>
      </div>
    </details>
  );
}
