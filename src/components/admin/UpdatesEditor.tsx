"use client";

import { useState, type ReactNode } from "react";
import { checkWhatsAppBot, saveWhatsAppSettings, testWhatsApp } from "@/app/admin/actions";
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

/** Our wording for one moment: how it looks to the customer, and each part as WATI asks for it. */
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
        <div className="grid gap-1"><span className="field-label">Message text for WATI</span>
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
            <p>The settings below are for another template. Once it is approved in WATI, press the button, then Save.</p>
            <button type="button" className="btn btn-outline !px-4 !py-2 text-[13px]" onClick={onUse}>Use this template</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Admin → Customer updates: our WhatsApp bot's address and key, and for each moment whether it sends, which approved
 * template it uses and what fills the template's parameters.
 */
export function UpdatesForm({ initial, moments, variables, ordersUrl }: {
  initial: WhatsAppView; moments: Moment[]; variables: [string, string][]; ordersUrl: string;
}) {
  const { v: s, setV: setS, was, saved } = useForm({
    enabled: initial.enabled, botUrl: initial.botUrl, botKey: "", events: initial.events,
  });
  const { events } = s;
  const [open, setOpen] = useState<UpdateEvent | null>(null);
  const [testMobile, setTestMobile] = useState("");
  const save = useSave();
  const test = useSave();
  const check = useSave();
  const setEv = (k: UpdateEvent, patch: Partial<WhatsAppView["events"][UpdateEvent]>) => setS(o => ({ ...o, events: { ...o.events, [k]: { ...o.events[k], ...patch } } }));

  const submit = () => save.run(() => saveWhatsAppSettings(s, { ...was, botKey: initial.botKey }), "Saved. The key is stored encrypted.",
    () => { setS(v => ({ ...v, botKey: "" })); saved({ ...s, botKey: "" }); });

  return (
    <form className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(); }}>
      {!initial.secretReady && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">
          The site has no SETTINGS_SECRET yet, so the key can&rsquo;t be saved. Add SETTINGS_SECRET to the site&rsquo;s environment, restart it, then come back here.
        </p>
      )}

      <section className="stamp grid gap-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="pw-h4">WhatsApp bot</h2>
          <Switch label="Send WhatsApp updates to customers" checked={s.enabled} onChange={v => setS(o => ({ ...o, enabled: v }))} />
        </div>
        <p className="meta">
          Messages go out through our own WhatsApp bot and its WATI account, from the bot&rsquo;s WhatsApp number. If the bot is away for a while,
          messages wait here and are tried again for about 16 hours.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid content-start gap-1"><span className="field-label">Bot address</span>
            <input className="field font-mono" type="url" autoComplete="off" spellCheck={false} placeholder="https://" value={s.botUrl} onChange={e => setS(o => ({ ...o, botUrl: e.target.value.trim() }))} /></label>
          <Secret label="Key" saved={initial.botKey} value={s.botKey} onChange={v => setS(o => ({ ...o, botKey: v }))}
            help={<>The same text as <code>SHOP_API_KEY</code> on the bot&rsquo;s server.</>} />
        </div>
        <div className="grid justify-items-start gap-2">
          <button type="button" className="btn btn-outline" disabled={check.pending} onClick={() => check.run(() => checkWhatsAppBot(), "")}>{check.pending ? "Checking…" : "Check connection"}</button>
          <check.Notice />
          <span className="meta">Checks the saved address and key: press Save first after a change. No message is sent.</span>
        </div>
      </section>

      <section className="stamp grid gap-2 p-5 md:p-6">
        <h2 className="pw-h4">Customer&rsquo;s agreement</h2>
        <p className="meta">
          Checkout has a box, “Send me updates about this order on WhatsApp”. It is empty to start with. Customers who do not tick it get no WhatsApp
          messages (their order shows “skipped”). Change its wording, or leave it empty to hide the box, in Website content → Checkout → “WhatsApp updates tick box”.
        </p>
      </section>

      <section className="stamp grid gap-4 p-5 md:p-6">
        <h2 className="pw-h4">Which moments send an update</h2>
        <p className="meta">
          Tick a moment to send it automatically. Each needs a template approved in WATI, with its name and language exactly as there. The bot sends
          only templates whose name starts with <code>mini_</code>. Under “Parameters”, write what fills the template&rsquo;s {"{{1}}"}, {"{{2}}"}… one per line, in order. For a template with
          named parameters write <code>name=value</code>, e.g. <code>customer_name={"{name}"}</code>. A moment that is not ticked can still be sent by hand from the order page.
        </p>
        <details className="rounded-xl border-2 border-ink bg-blue-tint p-3">
          <summary className="cursor-pointer font-bold">How to get our ready templates approved in WATI</summary>
          <ol className="mt-2 grid list-decimal gap-1 pl-5 text-[15px] font-semibold">
            <li>Open WATI → Broadcast → Template messages → New template.</li>
            <li>Choose Utility as the category and English as the language.</li>
            <li>Press Edit on a moment below. Copy its name, text, footer and button into WATI. Leave the header empty.</li>
            <li>WATI asks for an example of each {"{{1}}"}, {"{{2}}"}… Use the ones shown there.</li>
            <li>Submit it. When WATI says Approved, send yourself a test, then tick the moment and press Save.</li>
          </ol>
        </details>
        <details className="rounded-xl border-2 border-ink bg-yellow-tint p-3">
          <summary className="cursor-pointer font-bold">What you can put in a parameter</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {variables.map(([k, v]) => <li key={k} className="text-[14px]"><code className="font-bold">{`{${k}}`}</code> {v}</li>)}
          </ul>
          <p className="meta mt-2">Anything else is sent as written. An empty value is sent as “-”, because WhatsApp refuses empty parameters.</p>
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
                    <ReadyTemplate k={m.key} url={ordersUrl} used={ev.template === forMeta(m.key).name && ev.language === "en" && ev.body.trim() === forMeta(m.key).body}
                      onUse={() => setEv(m.key, { template: forMeta(m.key).name, language: "en", body: forMeta(m.key).body })} />
                    <label className="grid content-start gap-1"><span className="field-label">Name of this moment</span>
                      <input className="field" maxLength={60} value={ev.label} onChange={e => setEv(m.key, { label: e.target.value })} />
                      <span className="meta">Shown in the order&rsquo;s message list, and what {"{status}"} says.</span></label>
                    <label className="grid content-start gap-1"><span className="field-label">Template name (as in WATI)</span>
                      <input className="field font-mono" autoComplete="off" spellCheck={false} value={ev.template} onChange={e => setEv(m.key, { template: e.target.value.trim().toLowerCase() })} /></label>
                    <label className="grid content-start gap-1"><span className="field-label">Language code</span>
                      <input className="field font-mono" autoComplete="off" spellCheck={false} value={ev.language} onChange={e => setEv(m.key, { language: e.target.value.trim() })} />
                      <span className="meta">e.g. en, en_US, hi. Must match the approved template.</span></label>
                    <label className="grid gap-1 sm:col-span-2"><span className="field-label">Parameters ({"{{1}}"}, {"{{2}}"}…), one per line</span>
                      <textarea className="field min-h-[140px] font-mono !text-[14px]" spellCheck={false} value={ev.body} onChange={e => setEv(m.key, { body: e.target.value })} />
                      <span className="meta">Leave empty if the template has no parameters.</span></label>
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
