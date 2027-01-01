"use client";

import { useState, type ReactNode } from "react";
import { saveWhatsAppSettings, testWhatsApp } from "@/app/admin/actions";
import type { UpdateEvent, WhatsAppView } from "@/server/whatsapp";
import { TEMPLATE_FOOTER, forMeta } from "@/lib/whatsapp-templates";
import { useForm } from "./useForm";
import { useSave } from "./useSave";

type Moment = { key: UpdateEvent; label: string; when: string };

function Secret({ label, saved, value, onChange, help }: { label: string; saved: string | null; value: string; onChange: (v: string) => void; help?: ReactNode }) {
  return (
    <label className="grid content-start gap-1">
      <span className="field-label">{label}</span>
      <input className="field font-mono" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" spellCheck={false} value={value} onChange={e => onChange(e.target.value)}
        placeholder={saved ? `Saved (${saved}). Leave blank to keep it.` : "Not saved yet"} />
      {help && <span className="meta">{help}</span>}
    </label>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 font-bold">
      <input type="checkbox" className="size-5 accent-[var(--pw-pink)]" checked={checked} onChange={e => onChange(e.target.checked)} />{label}
    </label>
  );
}

function Copy({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState<boolean | null>(null);
  return (
    <button type="button" className="btn btn-outline !px-4 !py-2 text-[13px]" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => setDone(false))}>
      <span aria-live="polite">{done ? "Copied" : done === false ? "Couldn’t copy: select the text" : `Copy ${what}`}</span></button>
  );
}

/** Our wording for one moment: how it looks to the customer, and each part as Meta asks for it. */
function ReadyTemplate({ k, url, used, onUse }: { k: UpdateEvent; url: string; used: boolean; onUse: () => void }) {
  const t = forMeta(k);
  return (
    <div className="grid gap-5 sm:col-span-2 lg:grid-cols-2">
      <div className="grid content-start gap-2">
        <span className="field-label">What the customer gets</span>
        <div className="rounded-xl bg-[#efe7dc] p-3 text-[15px]">
          <p className="whitespace-pre-wrap break-words rounded-lg bg-white px-3.5 py-2.5">{t.preview.split("*").map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))}
            <span className="meta mt-2 block">{TEMPLATE_FOOTER}</span></p>
          <p className="mt-1 rounded-lg bg-white px-3.5 py-2 text-center font-bold text-[#027eb5]">{t.button}</p>
        </div>
      </div>
      <div className="grid content-start gap-3">
        <div className="grid gap-1"><span className="field-label">Message text for Meta</span>
          <pre className="field select-all whitespace-pre-wrap break-words font-sans !text-[14px]">{t.text}</pre>
          <div><Copy text={t.text} what="the text" /></div></div>
        <dl className="grid gap-1.5 text-[14px] [&_dt]:font-bold [&_dd]:break-words">
          <dt>Name</dt><dd className="font-mono">{t.name}</dd>
          <dt>Footer</dt><dd>{TEMPLATE_FOOTER}</dd>
          <dt>Examples</dt><dd>{t.examples.map((x, i) => <span key={i} className="block">{`{{${i + 1}}}`} {x}</span>)}</dd>
          <dt>Button (Visit website)</dt><dd>{t.button}<span className="block break-all font-mono text-[13px]">{url}</span></dd>
        </dl>
        {!used && (
          <div className="grid justify-items-start gap-2 rounded-xl border-2 border-ink bg-yellow-tint p-3 text-[14px] font-semibold">
            <p>The settings below are for another template. Once Meta has approved this one, press the button, then Save.</p>
            <button type="button" className="btn btn-outline !px-4 !py-2 text-[13px]" onClick={onUse}>Use this template</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Admin → Customer updates: the WhatsApp Cloud API keys (Meta), whether checkout asks the customer, and for each moment
 * whether it sends, which approved template it uses and what fills the template's parameters.
 */
export function UpdatesForm({ initial, moments, variables, webhookUrl, ordersUrl }: {
  initial: WhatsAppView; moments: Moment[]; variables: [string, string][]; webhookUrl: string; ordersUrl: string;
}) {
  const { v: s, setV: setS, was, saved } = useForm({
    enabled: initial.enabled, phoneNumberId: initial.phoneNumberId, businessAccountId: initial.businessAccountId, apiVersion: initial.apiVersion,
    accessToken: "", appSecret: "", verifyToken: initial.verifyToken, events: initial.events,
  });
  const { events } = s;
  const [open, setOpen] = useState<UpdateEvent | null>(null);
  const [testMobile, setTestMobile] = useState("");
  const save = useSave();
  const test = useSave();
  const setEv = (k: UpdateEvent, patch: Partial<WhatsAppView["events"][UpdateEvent]>) => setS(o => ({ ...o, events: { ...o.events, [k]: { ...o.events[k], ...patch } } }));

  const submit = () => save.run(() => saveWhatsAppSettings(s, { ...was, accessToken: initial.accessToken, appSecret: initial.appSecret }),
    "Saved. The access token and app secret are stored encrypted.",
    () => { const blank = { accessToken: "", appSecret: "" }; setS(v => ({ ...v, ...blank })); saved({ ...s, ...blank }); });
  const newToken = () => setS(v => ({ ...v, verifyToken: Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(16).padStart(2, "0")).join("") }));

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(); }}>
      {!initial.secretReady && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">
          The site has no SETTINGS_SECRET yet, so the access token can&rsquo;t be saved. Add SETTINGS_SECRET to the site&rsquo;s environment, restart it, then come back here.
        </p>
      )}

      <section className="stamp grid gap-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="pw-h4">WhatsApp · Meta Cloud API</h2>
          <Switch label="Send WhatsApp updates to customers" checked={s.enabled} onChange={v => setS(o => ({ ...o, enabled: v }))} />
        </div>
        <p className="meta">
          From Meta for Developers → your app → WhatsApp → API setup. Use a permanent access token (a System User token from Meta Business
          Settings), not the 24-hour test token. Messages are sent only with templates Meta has approved.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid content-start gap-1"><span className="field-label">Phone number ID</span>
            <input className="field font-mono" inputMode="numeric" autoComplete="off" spellCheck={false} value={s.phoneNumberId}
              onChange={e => setS(o => ({ ...o, phoneNumberId: e.target.value.replace(/\D/g, "") }))} /></label>
          <label className="grid content-start gap-1"><span className="field-label">WhatsApp Business Account ID <span className="font-semibold normal-case">(optional)</span></span>
            <input className="field font-mono" inputMode="numeric" autoComplete="off" spellCheck={false} value={s.businessAccountId}
              onChange={e => setS(o => ({ ...o, businessAccountId: e.target.value.replace(/\D/g, "") }))} /></label>
          <Secret label="Access token" saved={initial.accessToken} value={s.accessToken} onChange={v => setS(o => ({ ...o, accessToken: v }))} />
          <label className="grid content-start gap-1"><span className="field-label">API version</span>
            <input className="field font-mono" autoComplete="off" spellCheck={false} value={s.apiVersion} onChange={e => setS(o => ({ ...o, apiVersion: e.target.value.trim() }))} />
            <span className="meta">As in Meta&rsquo;s API setup page, e.g. v21.0.</span></label>
        </div>
        <div className="grid gap-4 border-t-2 border-ink pt-4 sm:grid-cols-2">
          <div className="grid content-start gap-1 sm:col-span-2">
            <span className="field-label">Delivery reports (optional): webhook address to add in Meta</span>
            <code className="field select-all break-all !text-[13px]">{webhookUrl}</code>
            <span className="meta">Meta → WhatsApp → Configuration → Webhook: paste this address and the verify token below, then subscribe to <b>messages</b>. Each message on an order then shows delivered, read or failed.</span>
          </div>
          <label className="grid content-start gap-1"><span className="field-label">Verify token</span>
            <span className="flex gap-2">
              <input className="field font-mono" autoComplete="off" spellCheck={false} value={s.verifyToken} onChange={e => setS(o => ({ ...o, verifyToken: e.target.value.trim() }))} />
              <button type="button" className="btn btn-outline shrink-0 !px-4" onClick={newToken}>Make one</button>
            </span></label>
          <Secret label="App secret" saved={initial.appSecret} value={s.appSecret} onChange={v => setS(o => ({ ...o, appSecret: v }))}
            help="Meta app → App settings → Basic. Used to check that delivery reports really come from Meta." />
        </div>
      </section>

      <section className="stamp grid gap-2 p-5 md:p-6">
        <h2 className="pw-h4">Customer&rsquo;s agreement</h2>
        <p className="meta">
          Checkout has a ticked box, “Send me updates about this order on WhatsApp”. Customers who untick it get no WhatsApp messages (their order shows
          “skipped”). Change its wording, or leave it empty to hide the box, in Website content → Checkout → “WhatsApp updates tick box”.
        </p>
      </section>

      <section className="stamp grid gap-4 p-5 md:p-6">
        <h2 className="pw-h4">Which moments send an update</h2>
        <p className="meta">
          Tick a moment to send it automatically. Each needs a template approved in Meta (WhatsApp Manager → Message templates), with its name and
          language exactly as there. Under “Parameters”, write what fills the template&rsquo;s {"{{1}}"}, {"{{2}}"}… one per line, in order. For a template with
          named parameters write <code>name=value</code>, e.g. <code>customer_name={"{name}"}</code>. A moment that is not ticked can still be sent by hand from the order page.
        </p>
        <details className="rounded-xl border-2 border-ink bg-blue-tint p-3">
          <summary className="cursor-pointer font-bold">How to get our ready templates approved in Meta</summary>
          <ol className="mt-2 grid list-decimal gap-1 pl-5 text-[15px] font-semibold">
            <li>Open WhatsApp Manager → Message templates → Create template.</li>
            <li>Choose Utility as the category and English as the language.</li>
            <li>Press Edit on a moment below. Copy its name, text, footer and button into Meta. Leave the header empty.</li>
            <li>Meta asks for an example of each {"{{1}}"}, {"{{2}}"}… Use the ones shown there.</li>
            <li>Submit it. When Meta says Active, send yourself a test, then tick the moment and press Save.</li>
          </ol>
        </details>
        <details className="rounded-xl border-2 border-ink bg-yellow-tint p-3">
          <summary className="cursor-pointer font-bold">What you can put in a parameter</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {variables.map(([k, v]) => <li key={k} className="text-[14px]"><code className="font-bold">{`{${k}}`}</code> {v}</li>)}
          </ul>
          <p className="meta mt-2">Anything else is sent as written. An empty value is sent as “-”, because Meta refuses empty parameters.</p>
        </details>
        <ul className="grid gap-3">
          {moments.map(m => {
            const ev = events[m.key];
            const isOpen = open === m.key;
            return (
              <li key={m.key} className="rounded-xl border-2 border-ink bg-white">
                <div className="flex flex-wrap items-center gap-3 p-3">
                  <Switch label={ev.label} checked={ev.on} onChange={v => setEv(m.key, { on: v })} />
                  <span className="meta">{m.when}</span>
                  <span className="ml-auto font-mono text-[13px]">{ev.template || "no template"} · {ev.language}</span>
                  <button type="button" className="link-line font-bold" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : m.key)}>{isOpen ? "Close" : "Edit"}</button>
                </div>
                {isOpen && (
                  <div className="grid gap-4 border-t-2 border-ink p-3 sm:grid-cols-2">
                    <ReadyTemplate k={m.key} url={ordersUrl} used={ev.template === forMeta(m.key).name && ev.language === "en" && ev.body.trim() === forMeta(m.key).body && !ev.header && !ev.button}
                      onUse={() => setEv(m.key, { template: forMeta(m.key).name, language: "en", body: forMeta(m.key).body, header: "", button: "" })} />
                    <label className="grid content-start gap-1"><span className="field-label">Name of this moment</span>
                      <input className="field" maxLength={60} value={ev.label} onChange={e => setEv(m.key, { label: e.target.value })} />
                      <span className="meta">Shown in the order&rsquo;s message list, and what {"{status}"} says.</span></label>
                    <label className="grid content-start gap-1"><span className="field-label">Template name (as in Meta)</span>
                      <input className="field font-mono" autoComplete="off" spellCheck={false} value={ev.template} onChange={e => setEv(m.key, { template: e.target.value.trim().toLowerCase() })} /></label>
                    <label className="grid content-start gap-1"><span className="field-label">Language code</span>
                      <input className="field font-mono" autoComplete="off" spellCheck={false} value={ev.language} onChange={e => setEv(m.key, { language: e.target.value.trim() })} />
                      <span className="meta">e.g. en, en_US, hi. Must match the approved template.</span></label>
                    <label className="grid gap-1 sm:row-span-2"><span className="field-label">Parameters ({"{{1}}"}, {"{{2}}"}…), one per line</span>
                      <textarea className="field min-h-[140px] font-mono !text-[14px]" spellCheck={false} value={ev.body} onChange={e => setEv(m.key, { body: e.target.value })} />
                      <span className="meta">Leave empty if the template has no parameters.</span></label>
                    <label className="grid content-start gap-1"><span className="field-label">Header parameter <span className="font-semibold normal-case">(optional)</span></span>
                      <input className="field font-mono" spellCheck={false} value={ev.header} onChange={e => setEv(m.key, { header: e.target.value })} />
                      <span className="meta">Only if the template&rsquo;s header has a {"{{1}}"} text parameter.</span></label>
                    <label className="grid content-start gap-1"><span className="field-label">Link button parameter <span className="font-semibold normal-case">(optional)</span></span>
                      <input className="field font-mono" spellCheck={false} value={ev.button} onChange={e => setEv(m.key, { button: e.target.value })} />
                      <span className="meta">Only if the template has a link button whose address ends in {"{{1}}"}, e.g. {"{order}"}.</span></label>
                    <div className="grid gap-2 sm:col-span-2">
                      <div className="flex flex-wrap items-end gap-3">
                        <label className="grid content-start gap-1"><span className="field-label">Test on your WhatsApp</span>
                          <input className="field w-[200px]" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={testMobile} onChange={e => setTestMobile(e.target.value.replace(/\D/g, ""))} /></label>
                        <button type="button" className="btn btn-outline" disabled={test.pending || testMobile.length !== 10}
                          onClick={() => test.run(() => testWhatsApp(m.key, testMobile), "")}>{test.pending ? "Sending…" : "Send a test"}</button>
                      </div>
                      <test.Notice />
                      <span className="meta">Uses the saved settings (press Save first after a change), with sample values: Test Customer, PWM-123456…</span>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-pink" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button>
        <save.Notice />
      </div>
    </form>
  );
}
