"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { saveCustomerEmailSettings, testCustomerEmail } from "@/app/admin/actions";
import {
  CUSTOMER_EMAILS, EMAIL_GROUPS, EMAIL_KEYS, customerSamples, customerWordingProblem, renderCustomerEmail,
  type CustomerEmail, type EmailFrame, type EmailKey,
} from "@/lib/customer-emails";
import { MovingPicture } from "./MovingPicture";
import { useForm } from "./useForm";
import { useSave } from "./useSave";

type View = { emails: Record<EmailKey, CustomerEmail>; enabled: boolean; ready: boolean };

const keyOf = (v: Pick<View, "emails">) => JSON.stringify(EMAIL_KEYS.map(k => {
  const e = v.emails[k], p = e.picture;
  return [e.on, !!e.pdf, e.subject.trim(), e.text.trim(), e.button.trim(), p.line1.trim(), p.line2.trim(), p.badge.trim(), p.text, p.tag, p.speed, p.pouch, p.back];
}));

const TICK = "size-5 shrink-0 accent-[var(--pw-pink)]";

/** Admin → Customer emails: a tick for each email a customer can get, with its wording, its moving picture and the real email beside it. */
export function CustomerEmailsForm({ initial, frame, logo, me }: { initial: View; frame: Omit<EmailFrame, "picture">; logo: string; me: string }) {
  const { v, setV, was, saved } = useForm({ emails: initial.emails });
  const save = useSave();
  const changed = keyOf(v) !== keyOf(initial);
  const setEmail = (k: EmailKey, patch: Partial<CustomerEmail>) => setV(o => ({ ...o, emails: { ...o.emails, [k]: { ...o.emails[k], ...patch } } }));

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); save.run(() => saveCustomerEmailSettings(v, was), "Saved.", () => saved(v)); }}>
      {!(initial.enabled && initial.ready) && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          {initial.ready ? "Emails are switched off, so customers get nothing yet. Switch them on in " : "The sending mailbox isn’t set up yet, so customers get nothing. Set it up in "}
          <Link className="link-line" href="/admin/integrations">Payments, OTP &amp; email</Link>. You can fill in this page before that.
        </p>
      )}
      {Object.entries(EMAIL_GROUPS).map(([group, name]) => (
        <section key={group} className="stamp grid gap-4 p-5 md:p-6">
          <h2 className="pw-h4">{name}</h2>
          <ul className="grid gap-3">
            {EMAIL_KEYS.filter(k => CUSTOMER_EMAILS[k].group === group).map(k => <EmailCard key={k} kind={k} e={v.emails[k]} set={p => setEmail(k, p)} frame={frame} logo={logo} me={me} canTest={initial.ready && !changed} />)}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-pink" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button>
        {changed && !save.pending && <span className="meta">You have changes that are not saved.</span>}
        <save.Notice />
      </div>
    </form>
  );
}

function EmailCard({ kind, e, set, frame, logo, me, canTest }: { kind: EmailKey; e: CustomerEmail; set: (p: Partial<CustomerEmail>) => void; frame: Omit<EmailFrame, "picture">; logo: string; me: string; canTest: boolean }) {
  const { label, when, details, wording } = CUSTOMER_EMAILS[kind];
  const [open, setOpen] = useState(false);
  const [still, setStill] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const test = useSave();
  const problem = customerWordingProblem(kind, e);

  /** Puts {detail} where the cursor is in the email. */
  const insert = (key: string) => {
    const el = box.current, text = `{${key}}`;
    const from = el?.selectionStart ?? e.text.length, end = el?.selectionEnd ?? from;
    set({ text: e.text.slice(0, from) + text + e.text.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(from + text.length, from + text.length); });
  };

  const shown = open ? renderCustomerEmail(kind, e, customerSamples(kind), { ...frame, picture: still }) : null;
  return (
    <li className="rounded-xl border-2 border-ink bg-white p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="flex items-center gap-3 font-bold"><input type="checkbox" className={TICK} checked={e.on} onChange={x => set({ on: x.target.checked })} />{label}</label>
        <span className="meta">{when}</span>
        <button type="button" className="link-line font-bold sm:ml-auto" aria-expanded={open} aria-label={`${open ? "Close" : "See and edit"}: ${label}`} onClick={() => setOpen(o => !o)}>{open ? "Close" : "See and edit"}</button>
      </div>
      {kind === "artworkApproved" && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex items-center gap-3 font-bold"><input type="checkbox" className={TICK} checked={!!e.pdf} onChange={x => set({ pdf: x.target.checked })} />Attach the approval PDF</label>
          <span className="meta">The approved designs, files and dispatch date. No prices.</span>
          <Link className="link-line font-bold sm:ml-auto" href="/admin/order-pdf/artwork">See and change the PDF</Link>
        </div>
      )}
      {(kind === "orderConfirmed" || kind === "kitRequested") && (
        <p className="mt-2"><Link className="link-line font-bold" href={kind === "kitRequested" ? "/admin/kit-pdf" : "/admin/order-pdf"}>See and change the PDF</Link></p>
      )}
      {shown && (
        <div className="mt-4 grid gap-5 border-t-2 border-ink pt-4 lg:grid-cols-2">
          <div className="grid min-w-0 content-start gap-3">
            <label className="grid gap-1"><span className="field-label">Subject</span>
              <input className="field" maxLength={200} value={e.subject} onChange={x => set({ subject: x.target.value })} /></label>
            <MovingPicture p={e.picture} set={x => set({ picture: { ...e.picture, ...x } })} logo={logo} label={label} onStill={setStill} />
            <label className="grid gap-1"><span className="field-label">Email</span>
              <textarea ref={box} className="field min-h-[280px] !text-[15px]" maxLength={5000} value={e.text} onChange={x => set({ text: x.target.value })} /></label>
            <details className="text-[15px]"><summary className="cursor-pointer font-bold">How to make the coloured boxes</summary>
              <ul className="mt-2 grid list-disc gap-1 pl-5">
                <li>An empty line starts a new part.</li>
                <li>End the first line of a part with a colon, like &ldquo;What to do now:&rdquo;, and the lines under it go in a box with that name.</li>
                <li>Lines like &ldquo;Courier: Delhivery&rdquo; become rows.</li>
                <li>A line whose detail is not known for an order is left out, and so is a box with nothing in it.</li>
              </ul></details>
            <p className="field-label">Add a detail</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(details).map(([k, d]) => (
                <button key={k} type="button" className="rounded-full border-2 border-ink bg-white px-3 py-1 text-[14px] font-bold hover:bg-yellow-tint" onClick={() => insert(k)}>{d.label}</button>
              ))}
            </div>
            <label className="grid gap-1"><span className="field-label">Button</span>
              <input className="field" maxLength={40} value={e.button} onChange={x => set({ button: x.target.value })} />
              <span className="meta">Opens Your orders on the website. Leave empty for no button.</span></label>
            {problem && <p role="alert" className="text-[14px] font-bold">{problem}</p>}
            <button type="button" className="link-line justify-self-start font-bold" onClick={() => set(wording)}>Put back the original email</button>
          </div>
          <div className="grid min-w-0 content-start gap-2">
            <span className="field-label">What the customer gets (sample details)</span>
            <p className="break-words rounded-xl border-2 border-ink bg-blue-tint px-4 py-2 text-[15px]"><b>Subject:</b> {shown.subject}</p>
            <iframe title={`Preview: ${label}`} srcDoc={shown.html} sandbox="" className="h-[1000px] w-full rounded-xl border-2 border-ink bg-white" />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-outline" disabled={!canTest || test.pending} onClick={() => test.run(() => testCustomerEmail(kind), "")}>{test.pending ? "Sending…" : "Send me this sample"}</button>
              <test.Notice />
            </div>
            <span className="meta">Goes to {me}. Save your changes first.</span>
          </div>
        </div>
      )}
    </li>
  );
}
