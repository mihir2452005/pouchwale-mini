"use client";

import { useState, type ReactNode } from "react";
import { checkTestOtp, saveIntegrations, sendTestOtp, testEmail, testRazorpay } from "@/app/admin/actions";
import { useSave } from "./useSave";

type Fast2sms = { method: "quick" | "otp" | "dlt"; otpId: string; senderId: string; messageId: string; variables: string };

type View = {
  secretReady: boolean;
  otp: { enabled: boolean; provider: "msg91" | "fast2sms" | "miniorange"; customerKey: string; phonePrefix: string; apiKey: string | null; fast2sms: Fast2sms & { apiKey: string | null }; msg91: { widgetId: string; authKey: string | null } };
  payments: { enabled: boolean; keyId: string; mode: "test" | "live" | null; keySecret: string | null; webhookSecret: string | null };
  email: { enabled: boolean; provider: "smtp" | "google" | "resend"; smtpHost: string; smtpPort: number; smtpUser: string; smtpPassword: string | null; backup: boolean; backupFrom: string; from: string; to: string; notify: Record<Notify, boolean>; routes: Record<TeamNotify, string>; apiKey: string | null; appPassword: string | null };
};

type Notify = "orders" | "sampleKit" | "callback" | "artwork" | "customerOrder";
type TeamNotify = Exclude<Notify, "customerOrder">;
const NOTIFY: [TeamNotify, string][] = [
  ["orders", "A new order comes in (online orders once they are paid)"],
  ["sampleKit", "Someone asks for a free sample kit"],
  ["callback", "Someone asks for a call back"],
  ["artwork", "A customer sends their artwork"],
];

/** A secret field: never shows the saved value, only its last 4 characters; leaving it blank keeps it. */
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

export function IntegrationsForm({ initial, webhookUrl }: { initial: View; webhookUrl: string }) {
  const [otp, setOtp] = useState({ ...initial.otp, apiKey: "", fast2sms: { ...initial.otp.fast2sms, apiKey: "" }, msg91: { ...initial.otp.msg91, authKey: "" } });
  const f2s = otp.fast2sms;
  const setF2s = (v: Partial<typeof f2s>) => setOtp(o => ({ ...o, fast2sms: { ...o.fast2sms, ...v } }));
  const [pay, setPay] = useState({ enabled: initial.payments.enabled, keyId: initial.payments.keyId, keySecret: "", webhookSecret: "" });
  const [mail, setMail] = useState({ ...initial.email, apiKey: "", appPassword: "", smtpPassword: "" });
  const save = useSave();
  const rzp = useSave();
  const mailTest = useSave();
  const otpTest = useSave();
  const [testMobile, setTestMobile] = useState("");
  const [txId, setTxId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const mode = pay.keyId.startsWith("rzp_live_") ? "live" : pay.keyId.startsWith("rzp_test_") ? "test" : null;

  const submit = () => save.run(() => saveIntegrations({ otp, payments: pay, email: mail }), "Saved. Secrets are stored encrypted.", () => {
    setOtp(o => ({ ...o, apiKey: "", fast2sms: { ...o.fast2sms, apiKey: "" }, msg91: { ...o.msg91, authKey: "" } }));
    setPay(p => ({ ...p, keySecret: "", webhookSecret: "" }));
    setMail(m => ({ ...m, apiKey: "", appPassword: "", smtpPassword: "" }));
  });

  return (
    <div className="grid gap-6">
      {!initial.secretReady && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold">
          The site has no SETTINGS_SECRET yet, so keys can&rsquo;t be saved. Add SETTINGS_SECRET (a random value of at least 32 characters)
          to the site&rsquo;s environment, restart it, then come back here.
        </p>
      )}

      <form className="grid gap-6" onSubmit={e => { e.preventDefault(); submit(); }}>
        <section className="stamp grid gap-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="pw-h4">Phone OTP</h2>
            <Switch label="Use for the shop's OTP" checked={otp.enabled} onChange={v => setOtp(o => ({ ...o, enabled: v }))} />
          </div>
          <p className="meta">Checks the customer&rsquo;s mobile number at checkout, on the free sample kit form and when signing in to Your orders.</p>
          <fieldset className="grid gap-2">
            <legend className="field-label mb-1">Send the SMS with</legend>
            <div className="flex flex-wrap gap-2">
              {([["msg91", "MSG91"], ["fast2sms", "Fast2SMS"], ["miniorange", "miniOrange"]] as const).map(([id, label]) => (
                <label key={id} className={`btn ${otp.provider === id ? "btn-ink" : "btn-outline"} cursor-pointer`}>
                  <input type="radio" name="otp-provider" className="sr-only" checked={otp.provider === id} onChange={() => setOtp(o => ({ ...o, provider: id }))} />{label}
                </label>
              ))}
            </div>
          </fieldset>
          {otp.provider === "msg91" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid content-start gap-1"><span className="field-label">MSG91 Widget ID</span>
                <input className="field font-mono" autoComplete="off" spellCheck={false} value={otp.msg91.widgetId}
                  onChange={e => setOtp(o => ({ ...o, msg91: { ...o.msg91, widgetId: e.target.value.trim() } }))} />
                <span className="meta">MSG91 → OTP → Widgets. The code&rsquo;s length and the SMS text are set there too.</span></label>
              <Secret label="MSG91 Auth Key" saved={initial.otp.msg91.authKey} value={otp.msg91.authKey}
                onChange={v => setOtp(o => ({ ...o, msg91: { ...o.msg91, authKey: v.trim() } }))} help="MSG91 → your name at the top → Authkey. Not the widget's token." />
            </div>
          ) : otp.provider === "fast2sms" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Secret label="Fast2SMS API key" saved={initial.otp.fast2sms.apiKey} value={f2s.apiKey} onChange={v => setF2s({ apiKey: v.trim() })}
                help="Fast2SMS → Settings → API Key." />
              <label className="grid content-start gap-1"><span className="field-label">Type of SMS</span>
                <select className="field" value={f2s.method} onChange={e => setF2s({ method: e.target.value as Fast2sms["method"] })}>
                  <option value="quick">Quick SMS (only the API key)</option>
                  <option value="otp">OTP message (needs an OTP Template ID)</option>
                  <option value="dlt">DLT SMS (needs Sender ID and Message ID)</option>
                </select>
                <span className="meta">{f2s.method === "quick" ? "Works straight away. The other two usually cost less per SMS." : f2s.method === "otp" ? "Fast2SMS asks you to verify your website first, under OTP Message." : "Uses your own DLT-approved sender and template, from DLT Manager."}</span></label>
              {f2s.method === "otp" && (
                <label className="grid content-start gap-1"><span className="field-label">OTP Template ID</span>
                  <input className="field font-mono" autoComplete="off" spellCheck={false} value={f2s.otpId} onChange={e => setF2s({ otpId: e.target.value.trim() })} /></label>
              )}
              {f2s.method === "dlt" && <>
                <label className="grid content-start gap-1"><span className="field-label">DLT Sender ID</span>
                  <input className="field font-mono" autoComplete="off" spellCheck={false} maxLength={6} value={f2s.senderId} onChange={e => setF2s({ senderId: e.target.value.trim() })} /></label>
                <label className="grid content-start gap-1"><span className="field-label">DLT Message ID</span>
                  <input className="field font-mono" autoComplete="off" spellCheck={false} inputMode="numeric" value={f2s.messageId} onChange={e => setF2s({ messageId: e.target.value.trim() })} />
                  <span className="meta">The number Fast2SMS shows in DLT Manager, not the long template ID.</span></label>
              </>}
              {f2s.method !== "quick" && (
                <label className="grid content-start gap-1"><span className="field-label">Template values (optional)</span>
                  <input className="field font-mono" autoComplete="off" spellCheck={false} placeholder="{otp}" value={f2s.variables} onChange={e => setF2s({ variables: e.target.value })} />
                  <span className="meta">Only if your template has more than the code in it: every value in order, separated by |, with {"{otp}"} where the code goes.</span></label>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1"><span className="field-label">Customer Key</span>
                <input className="field font-mono" autoComplete="off" spellCheck={false} value={otp.customerKey} onChange={e => setOtp(o => ({ ...o, customerKey: e.target.value.trim() }))} /></label>
              <Secret label="API Key" saved={initial.otp.apiKey} value={otp.apiKey} onChange={v => setOtp(o => ({ ...o, apiKey: v }))} />
              <label className="grid gap-1"><span className="field-label">Prefix before the mobile number</span>
                <input className="field font-mono" autoComplete="off" spellCheck={false} maxLength={5} placeholder="+91" value={otp.phonePrefix}
                  onChange={e => setOtp(o => ({ ...o, phonePrefix: e.target.value.replace(/[^\d+]/g, "") }))} />
                <span className="meta">
                  Sent to miniOrange as <code className="font-bold">{otp.phonePrefix}9876543210</code>. Type +91, 91, or leave it empty, whichever your miniOrange account accepts (check with the test below).
                </span></label>
            </div>
          )}
        </section>

        <section className="stamp grid gap-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="pw-h4">Payments · Razorpay {mode && <span className="chip ml-2 !bg-yellow align-middle">{mode === "live" ? "Live keys" : "Test keys"}</span>}</h2>
            <Switch label="Take payments at checkout" checked={pay.enabled} onChange={v => setPay(p => ({ ...p, enabled: v }))} />
          </div>
          <p className="meta">Razorpay dashboard → Account &amp; Settings → API Keys. Start with Test mode keys (rzp_test_…); switch to Live keys after Razorpay activates your account.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1"><span className="field-label">Key Id</span>
              <input className="field font-mono" autoComplete="off" spellCheck={false} placeholder="rzp_test_…" value={pay.keyId} onChange={e => setPay(p => ({ ...p, keyId: e.target.value.trim() }))} /></label>
            <Secret label="Key Secret" saved={initial.payments.keySecret} value={pay.keySecret} onChange={v => setPay(p => ({ ...p, keySecret: v }))}
              help="Razorpay shows it only once, when the key is made." />
            <Secret label="Webhook Secret" saved={initial.payments.webhookSecret} value={pay.webhookSecret} onChange={v => setPay(p => ({ ...p, webhookSecret: v }))}
              help="A password you choose when adding the webhook in Razorpay. Type the same one here." />
            <div className="grid gap-1">
              <span className="field-label">Webhook URL to add in Razorpay</span>
              <code className="field select-all break-all !text-[13px]">{webhookUrl}</code>
              <span className="meta">Account &amp; Settings → Webhooks → Add New Webhook. Events: payment.authorized, payment.captured, payment.failed, order.paid. Must be your public https address (not localhost).</span>
            </div>
          </div>
        </section>

        <section className="stamp grid gap-4 p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="pw-h4">Team email</h2>
            <Switch label="Send emails to the team" checked={mail.enabled} onChange={v => setMail(m => ({ ...m, enabled: v }))} />
          </div>
          <fieldset className="grid gap-2">
            <legend className="field-label mb-1">Send from</legend>
            <div className="flex flex-wrap gap-2">
              {([["smtp", "SMTP"], ["google", "Google Workspace mailbox"], ["resend", "Resend"]] as const).map(([id, label]) => (
                <label key={id} className={`btn ${mail.provider === id ? "btn-ink" : "btn-outline"} cursor-pointer`}>
                  <input type="radio" name="mail-provider" className="sr-only" checked={mail.provider === id} onChange={() => setMail(m => ({ ...m, provider: id }))} />{label}
                </label>
              ))}
            </div>
          </fieldset>
          {mail.provider === "smtp" ? (
            <p className="meta">
              Works with any mail provider. Copy the server, port, username and password from your provider&rsquo;s SMTP settings page.
              Render&rsquo;s free servers block ports 465 and 587: choose 2525 if your provider has it, or use a paid Render plan.
            </p>
          ) : mail.provider === "google" ? (
            <p className="meta">
              Use a mailbox on your Google Workspace, e.g. orders@pouchwale.com. Sign in to it, turn on 2-Step Verification
              (myaccount.google.com → Security), then open myaccount.google.com/apppasswords, make an app password named
              &ldquo;Website&rdquo; and paste the 16 letters here. If App passwords is missing, your Workspace admin must allow
              2-Step Verification for users. Google sends up to about 2,000 emails a day from one mailbox.
            </p>
          ) : (
            <p className="meta">
              Create a free account at resend.com, add and verify your domain (Domains → Add domain, then the DNS records it shows), and make an API key
              (API Keys → Create, &ldquo;Sending access&rdquo;). Until a domain is verified, Resend only sends from onboarding@resend.dev to the email you signed up with.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {mail.provider === "smtp" ? <>
              <label className="grid gap-1"><span className="field-label">SMTP server</span>
                <input className="field font-mono" autoComplete="off" spellCheck={false} placeholder="smtp.yourprovider.com" value={mail.smtpHost} onChange={e => setMail(m => ({ ...m, smtpHost: e.target.value.trim() }))} /></label>
              <label className="grid gap-1"><span className="field-label">Port</span>
                <select className="field" value={mail.smtpPort} onChange={e => setMail(m => ({ ...m, smtpPort: Number(e.target.value) }))}>
                  {[587, 465, 2525, 2587, 2465].map(p => <option key={p} value={p}>{p}</option>)}
                </select>
                <span className="meta">The connection is always encrypted.</span></label>
              <label className="grid gap-1"><span className="field-label">Username</span>
                <input className="field font-mono" autoComplete="off" spellCheck={false} value={mail.smtpUser} onChange={e => setMail(m => ({ ...m, smtpUser: e.target.value }))} />
                <span className="meta">Often the full email address.</span></label>
              <Secret label="SMTP password" saved={initial.email.smtpPassword} value={mail.smtpPassword} onChange={v => setMail(m => ({ ...m, smtpPassword: v }))} help="Stored encrypted. Type it again if you change the server or username." />
            </> : mail.provider === "google"
              ? <Secret label="App password" saved={initial.email.appPassword} value={mail.appPassword} onChange={v => setMail(m => ({ ...m, appPassword: v }))} help="16 letters from Google. Spaces don't matter." />
              : <Secret label="API key" saved={initial.email.apiKey} value={mail.apiKey} onChange={v => setMail(m => ({ ...m, apiKey: v }))} help="Starts with re_." />}
            <label className="grid gap-1"><span className="field-label">Sender</span>
              <input className="field" autoComplete="off" spellCheck={false} placeholder="Pouchwale Mini <orders@pouchwale.com>" value={mail.from} onChange={e => setMail(m => ({ ...m, from: e.target.value }))} />
              <span className="meta">{mail.provider === "smtp" ? "An address your mail provider lets you send from." : mail.provider === "google" ? "The Google mailbox the app password belongs to. The name before it is optional." : "An address on the domain you verified in Resend."}</span></label>
            <label className="grid gap-1 sm:col-span-2"><span className="field-label">Team email addresses</span>
              <input className="field" autoComplete="off" spellCheck={false} placeholder="sales@pouchwale.com, owner@pouchwale.com" value={mail.to} onChange={e => setMail(m => ({ ...m, to: e.target.value }))} />
              <span className="meta">They get every email ticked below, unless you choose other people for it. Separate several with commas.</span></label>
          </div>
          {mail.provider !== "resend" && (
            <fieldset className="grid gap-3">
              <legend className="field-label mb-1">Backup</legend>
              <Switch label="If it fails, send with Resend" checked={mail.backup} onChange={v => setMail(m => ({ ...m, backup: v }))} />
              {mail.backup && <>
                <p className="meta">
                  Works once a Resend API key is saved. Make one at resend.com (API Keys → Create, &ldquo;Sending access&rdquo;) after verifying your domain there.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Secret label="Resend API key" saved={initial.email.apiKey} value={mail.apiKey} onChange={v => setMail(m => ({ ...m, apiKey: v }))} help="Starts with re_." />
                  <label className="grid gap-1"><span className="field-label">Backup sender</span>
                    <input className="field" autoComplete="off" spellCheck={false} placeholder="Same as the sender above" value={mail.backupFrom} onChange={e => setMail(m => ({ ...m, backupFrom: e.target.value }))} />
                    <span className="meta">Must be on the domain you verified in Resend. Blank uses the sender above.</span></label>
                </div>
              </>}
            </fieldset>
          )}
          <fieldset className="grid gap-2">
            <legend className="field-label mb-1">Email the team when</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {NOTIFY.map(([id, label]) => (
                <div key={id} className="grid content-start gap-2">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1 size-4 accent-[var(--pw-pink)]" checked={mail.notify[id]} onChange={e => setMail(m => ({ ...m, notify: { ...m.notify, [id]: e.target.checked } }))} />
                    <span>{label}</span>
                  </label>
                  {/* who gets this kind: blank means the team addresses above */}
                  <label className="grid gap-1 pl-6"><span className="sr-only">Send to, for: {label}</span>
                    <input className="field" autoComplete="off" spellCheck={false} disabled={!mail.notify[id]} placeholder="Send to: the team addresses above"
                      value={mail.routes[id]} onChange={e => setMail(m => ({ ...m, routes: { ...m.routes, [id]: e.target.value } }))} />
                  </label>
                </div>
              ))}
            </div>
            <span className="meta">Type who gets each kind of email, e.g. orders to the person who handles orders and sample kits to sales. Left blank, it goes to the team addresses. For artwork, type your designers&apos; addresses: the files are attached to the email, up to 17 MB in all; bigger ones are listed with a link to the order.</span>
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="field-label mb-1">Email customers</legend>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--pw-pink)]" checked={mail.notify.customerOrder} onChange={e => setMail(m => ({ ...m, notify: { ...m.notify, customerOrder: e.target.checked } }))} />
              <span>Their order confirmation, when the order is confirmed (paid online, or placed while online payments are off). Only to customers who give an email at checkout; sent from the sender above, and replies go to the first team address. The wording is in Website content → Order confirmation email.</span>
            </label>
          </fieldset>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-pink btn-pop" disabled={save.pending || !initial.secretReady}>{save.pending ? "Saving…" : "Save"}</button>
          <save.Notice />
        </div>
      </form>

      <section className="stamp grid gap-4 p-5 md:p-6">
        <h2 className="pw-h4">Check the saved keys</h2>
        <div className="grid gap-2">
          <p className="font-bold">Razorpay</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-outline" disabled={rzp.pending} onClick={() => rzp.run(testRazorpay, "")}>{rzp.pending ? "Checking…" : "Check Razorpay keys"}</button>
            <rzp.Notice />
          </div>
          <span className="meta">A read-only call to Razorpay. No payment is made.</span>
        </div>
        <div className="grid gap-2 border-t-2 border-ink pt-4">
          <p className="font-bold">Phone OTP</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1"><span className="field-label">Your mobile</span>
              <input className="field w-[200px]" inputMode="numeric" maxLength={10} value={testMobile} onChange={e => { setTestMobile(e.target.value.replace(/\D/g, "")); setTxId(null); }} /></label>
            <button type="button" className="btn btn-outline" disabled={otpTest.pending || testMobile.length !== 10}
              onClick={() => otpTest.run(() => sendTestOtp(testMobile), "", r => setTxId(r.txId))}>Send test OTP</button>
            {txId && <>
              <label className="grid gap-1"><span className="field-label">Code from the SMS</span>
                <input className="field w-[140px]" inputMode="numeric" maxLength={8} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} /></label>
              <button type="button" className="btn btn-ink" disabled={otpTest.pending || code.length < 4} onClick={() => otpTest.run(() => checkTestOtp(txId, code), "")}>Check code</button>
            </>}
          </div>
          <otpTest.Notice />
          <span className="meta">Sends a real SMS with the keys saved above (press Save first after a change) and uses SMS credit.</span>
        </div>
        <div className="grid gap-2 border-t-2 border-ink pt-4">
          <p className="font-bold">Team email</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-outline" disabled={mailTest.pending} onClick={() => mailTest.run(testEmail, "")}>{mailTest.pending ? "Sending…" : "Send a test email"}</button>
            <mailTest.Notice />
          </div>
          <span className="meta">Sends a test to the team addresses saved above, one through the main sender and one through the backup, and says which worked. Press Save first after a change.</span>
        </div>
      </section>
    </div>
  );
}
