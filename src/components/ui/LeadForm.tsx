"use client";

import RichText from "@/content/RichText";
import { Fragment, useEffect, useEffectEvent, useId, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, CircleAlert } from "lucide-react";
import { savedDetails } from "@/app/account-actions";
import type { SavedDetails } from "@/server/customer";
import { confirmKitPayment, submitLead, type LeadKind, type LeadState } from "@/app/lead-actions";
import { payWithRazorpay } from "@/components/checkout/razorpay";
import { inr } from "@/lib/catalog";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { scrollToY } from "@/components/layout/SmoothScroll";
import { usePhoneOtp } from "@/components/ui/usePhoneOtp";
import { usePincodeCity } from "@/components/ui/usePincodeCity";
import CityChoices from "@/components/ui/CityChoices";
import { useContent, useFill } from "@/content/SiteProvider";
import { useHold, useKeep } from "@/store/keep";
import { pressed } from "@/store/presses";

export type LeadField = {
  name: string;
  label: string;
  type?: "text" | "email" | "tel" | "textarea" | "select";
  options?: readonly string[];
  autoComplete?: string;
  optional?: boolean;
  wide?: boolean;
  defaultValue?: string;
  hint?: string;
  /** a mobile number that must be verified with an OTP before the form can be sent */
  otp?: boolean;
  /** sits side by side with the next `pair` field even on phones (short fields such as city and pincode) */
  pair?: boolean;
  /**
   * "pincode": 6 digits only; "city": filled in from the pincode once it is complete (still editable).
   * With "address" (and "name", "email") a returning customer's saved details fill in once the OTP is verified.
   */
  role?: "pincode" | "city" | "name" | "address" | "email";
};

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
/** The same place? The kit is posted to an address: orders that differ only in name or GST number are one choice. */
const samePlace = (a: Pick<SavedDetails, "address" | "city" | "pincode">, b: typeof a) => same(a.address, b.address) && same(a.city, b.city) && a.pincode === b.pincode;

/**
 * Enquiry form: validated by the submitLead Server Function, errors shown under each field,
 * focus moves to the first problem, and a colour-block thank-you wipes in on success.
 */
export default function LeadForm({ kind, fields, submit, done, note, fee, compact }: {
  kind: LeadKind;
  fields: LeadField[];
  submit: string;
  done: { title: string; body: string; note?: string };
  note?: string;
  /** what sending the form costs: always shown under the button, before and after the number is verified */
  fee?: { label: string; text: string };
  /** tighter spacing and a shorter address box, for a form that has to fit inside one slide */
  compact?: boolean;
}) {
  const id = useId();
  const { forms: fm, sampleKit: kit, checkout: co } = useContent();
  const fill = useFill();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<LeadState>({ status: "idle" });
  const [pending, start] = useTransition();
  const still = useReducedMotion();
  const errors = state.status === "error" ? state.errors : {};
  // OTP check for the mobile field: a real SMS once switched on in Admin → Payments & OTP, otherwise the demo
  const needsOtp = fields.some(f => f.otp);
  const otp = usePhoneOtp("form");
  const blocked = needsOtp && !otp.verified;
  // pincode first, then the city fills itself in
  const [pincode, setPincode] = useState("");
  const [city, setCity] = useState("");
  const pin = usePincodeCity(fields.some(f => f.role === "pincode") ? pincode : "", city, setCity);
  // a returning customer: once the OTP proves the number is theirs, the latest address they ordered to fills in, and the
  // dropdown offers the others. A name or email they typed themselves is kept.
  const [who, setWho] = useState({ name: "", address: "", email: "" });
  const [saved, setSaved] = useState<SavedDetails[]>([]);
  const usesSaved = fields.some(f => f.role === "address");
  const keepTyped = (key: "name" | "email", next: string) => (who[key].trim() && !saved.some(s => same(s[key], who[key])) ? who[key] : next || who[key]);
  const fillIn = (d: SavedDetails) => {
    pin.keepCity();
    setWho({ name: keepTyped("name", d.name), address: d.address, email: keepTyped("email", d.email) });
    setPincode(d.pincode); setCity(d.city);
  };
  const clearPlace = () => { setWho(w => ({ ...w, address: "" })); setPincode(""); setCity(""); };
  const onSaved = useEffectEvent((list: SavedDetails[]) => {
    const places = list.filter((d, i) => list.findIndex(x => samePlace(x, d)) === i);
    setSaved(places);
    if (places.length && !who.address.trim() && !pincode && !city.trim()) fillIn(places[0]);
  });
  useEffect(() => {
    if (!usesSaved || !otp.proof) return;
    let live = true;
    savedDetails(otp.mobile, otp.proof).then(list => { if (live) onSaved(list); }, () => {});
    return () => { live = false; };
  }, [usesSaved, otp.proof, otp.mobile]);
  const picked = saved.findIndex(s => samePlace(s, { address: who.address, city, pincode }));
  /** Another number may be another person: the details that came with the last one go too (typed ones stay). */
  const changeMobile = (v: string) => {
    otp.setMobile(v);
    if (!saved.length || v.replace(/\D/g, "") === otp.mobile) return;
    if (picked >= 0) clearPlace();
    setWho(w => ({ ...w, name: saved.some(s => same(s.name, w.name)) ? "" : w.name, email: saved.some(s => same(s.email, w.email)) ? "" : w.email }));
    setSaved([]);
  };

  // an automatic update of the page keeps what was entered (or the thank-you), and waits while the form is being sent or paid
  useHold(pending);
  useKeep(`form-${kind}`, () => {
    const data = form.current ? new FormData(form.current) : null;
    const plain = fields.filter(f => !f.role && !f.otp).map(f => [f.name, String(data?.get(f.name) ?? "")] as const);
    return { who, pincode, city, plain, sent: state.status === "ok" ? state : null };
  }, k => {
    pin.keepCity();
    setWho(k.who); setPincode(k.pincode); setCity(k.city);
    for (const [name, value] of k.plain) {
      const el = form.current?.elements.namedItem(name);
      if (value && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) el.value = value;
    }
    if (k.sent) setState(k.sent);
  });

  // the thank-you is much shorter than the form it replaces: bring it into view, or on a phone it ends up above the screen
  const thanks = useRef<HTMLDivElement>(null);
  const sent = state.status === "ok";
  useEffect(() => {
    const el = sent ? thanks.current : null, box = el?.closest<HTMLElement>("[data-scroll-box]");
    if (!el) return;
    if (box) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: "smooth" });
    const top = el.getBoundingClientRect().top;
    if (top < 110 || top > window.innerHeight - 240) scrollToY(window.scrollY + top - 120);
  }, [sent]);

  // after a failed submit, take the user straight to the first field that needs fixing.
  // The smooth scroller would cancel the browser's own focus scroll, so glide there through it.
  useEffect(() => {
    if (state.status !== "error") return;
    const field = form.current?.querySelector<HTMLElement>("[aria-invalid='true']");
    if (!field) {
      // a problem about no single field is shown under the button: bring that line into view
      const alert = form.current?.querySelector<HTMLElement>("[role='alert']"), box = alert?.closest<HTMLElement>("[data-scroll-box]");
      if (alert && box) box.scrollTo({ top: box.scrollTop + alert.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 24, behavior: "smooth" });
      else if (alert && alert.getBoundingClientRect().bottom > window.innerHeight - 24) scrollToY(window.scrollY + alert.getBoundingClientRect().bottom - window.innerHeight + 24);
      return;
    }
    const label = form.current?.querySelector(`label[for="${field.id}"]`) ?? field;
    // inside a panel that scrolls on its own, bring the field into view there, without moving the page
    const box = label.closest<HTMLElement>("[data-scroll-box]");
    if (box) box.scrollTo({ top: box.scrollTop + label.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: "smooth" });
    else {
      const top = label.getBoundingClientRect().top;
      if (top < 140 || top > window.innerHeight - 120) scrollToY(window.scrollY + top - 160);
    }
    field.focus({ preventScroll: true });
  }, [state]);

  /** The kit's shipping: Razorpay's window, then our server checks the payment. Closing it leaves the form as it was, to try again. */
  async function payShipping(p: Extract<LeadState, { status: "pay" }>, data: FormData): Promise<LeadState> {
    const problem = (text: string): LeadState => ({ status: "error", errors: { form: [text] } });
    const mobile = otp.mobile;
    const outcome = await payWithRazorpay({
      ...p.razorpay, code: p.ref, mobile, name: String(data.get("name") ?? ""), email: String(data.get("email") ?? ""),
      shopName: co.payName, description: fill(kit.payDescription), failedReason: co.payFailedReason,
    }).catch(() => null);
    if (!outcome) return problem(co.payWindowFailed);
    if ("closed" in outcome) return problem(fill(kit.payNotFinished));
    if ("failed" in outcome) return problem(fill(co.payFailed, { reason: outcome.failed, id: p.ref }));
    const r = await confirmKitPayment({ ref: p.ref, mobile, ...outcome.paid }).catch(() => null);
    if (r?.ok) return { status: "ok", ref: p.ref, paid: r.paid };
    // paid, but not confirmed yet: thank them and say so, never invite a second payment
    if (!r || r.paidPending) return { status: "ok", ref: p.ref, notice: r ? r.error : fill(co.payUnconfirmed, { id: p.ref }) };
    return problem(r.error);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (blocked) return;
    const data = new FormData(e.currentTarget);
    // a failed call to the site (offline, or a page left open across an update) shows the "couldn't reach us" line
    start(async () => {
      let res = await submitLead(kind, data).catch((): LeadState => ({ status: "error", errors: { form: [fm.offline] } }));
      if (res.status === "pay") res = await payShipping(res, data);
      // the OTP check expired: back to "Send OTP" for the same number, the reason shown beside it (not twice under the field)
      if (res.status === "error" && res.reverify) {
        const { phone, ...rest } = res.errors;
        otp.reverify(phone?.[0] ?? "");
        return setState({ status: "error", errors: rest });
      }
      setState(res);
    });
  }

  if (state.status === "ok") {
    return (
      <motion.div ref={thanks} role="status"
        initial={still ? false : { clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: "inset(0 0% 0 0)" }}
        transition={{ duration: 0.36, ease: [0.2, 0.8, 0.2, 1] }}
        className={`rounded-[20px] border-[3px] border-ink bg-yellow shadow-pw-lg ${compact ? "p-6 md:p-8" : "p-8 md:p-12"}`}>
        <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-ink bg-pink text-white"><Check size={30} strokeWidth={3} /></span>
        <p className="pw-h2 mt-6">{done.title}</p>
        <p className="mt-3 max-w-[48ch] text-[18px] font-semibold leading-[1.5]">{done.body}</p>
        <p className="meta mt-6 !text-ink">{fill(fm.reference, { ref: state.ref })}</p>
        {state.paid ? <p className="meta mt-1 !text-ink">{fill(kit.donePaid, { amount: inr(state.paid) })}</p> : null}
        {state.notice && <p className="mt-3 max-w-[48ch] text-[15px] font-bold">{state.notice}</p>}
        {done.note && <p className="meta mt-1 !text-ink">{done.note}</p>}
      </motion.div>
    );
  }

  return (
    <form ref={form} data-kept onSubmit={onSubmit} noValidate className={`grid ${compact ? "grid-cols-2 gap-x-3 gap-y-3 sm:gap-x-4 lg:h700:gap-y-2.5" : "gap-x-6 gap-y-4 sm:grid-cols-2 sm:gap-y-5"}`}>
      {fields.map(f => {
        const fid = `${id}-${f.name}`;
        const err = errors[f.name]?.[0] ?? (f.otp ? errors.phoneVerified?.[0] : undefined);
        const described = [f.hint && `${fid}-hint`, err && `${fid}-err`].filter(Boolean).join(" ") || undefined;
        const common = {
          id: fid, name: f.name, defaultValue: f.defaultValue, autoComplete: f.autoComplete,
          required: !f.optional, "aria-invalid": err ? true : undefined, "aria-describedby": described,
          className: `field ${compact ? "!py-[9px]" : ""} ${err ? "!border-pink-shade" : ""}`,
        };
        const role = f.role;
        // filled in from the saved details, so their value lives in `who`
        const box = role === "name" || role === "address" || role === "email"
          ? { ...common, defaultValue: undefined, value: who[role], onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setWho(w => ({ ...w, [role]: e.target.value })) }
          : common;
        const field = (
          <div key={f.name} className={f.wide || f.type === "textarea" ? "col-span-2" : compact && !f.pair ? "max-sm:col-span-2" : undefined}>
            <label htmlFor={fid} className="field-label">
              {f.label}{f.optional && <span className="normal-case tracking-normal"> {fm.optional}</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea {...box} rows={compact ? 2 : 4} className={`${common.className} resize-y ${compact ? "!min-h-0 h-[68px] lg:h700:h-[48px]" : "max-sm:!min-h-0 max-sm:h-[88px]"}`} />
            ) : f.type === "select" ? (
              <div className="relative">
                <select {...common} defaultValue={f.defaultValue ?? ""} className={`${common.className} appearance-none pr-12`}>
                  <option value="" disabled>{fm.chooseOne}</option>
                  {f.options?.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
                <ChevronDown aria-hidden size={20} strokeWidth={2.4} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
              </div>
            ) : f.otp ? (
              <>
                <div className="flex gap-2 max-[374px]:flex-col">
                  <input {...common} type="tel" inputMode="numeric" placeholder={fm.mobilePlaceholder} value={otp.mobile} className={`${common.className} ${compact ? "lg:max-xl:!px-3" : ""}`} readOnly={otp.verified}
                    onChange={e => changeMobile(e.target.value)} />
                  {!otp.sent && (
                    <button type="button" data-press="kit-otp" className="btn btn-yellow shrink-0 !px-4" disabled={!otp.mobileOk || otp.pending} onClick={otp.send}>{otp.pending ? fm.sending : fm.sendOtp}</button>
                  )}
                </div>
                {otp.sent && !otp.verified && (
                  <div className="mt-3 flex gap-2">
                    <input aria-label={fm.otpLabel} className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder={fm.otpPlaceholder}
                      value={otp.code} onChange={e => otp.setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (otp.canVerify) { pressed("kit-verify"); otp.verify(); } } }} />
                    <button type="button" data-press="kit-verify" className="btn btn-ink shrink-0 !px-4" disabled={!otp.canVerify || otp.pending} onClick={otp.verify}>{otp.pending ? fm.checking : fm.verify}</button>
                  </div>
                )}
                {/* only the status is announced: the resend countdown ticks every second and stays out of the live region */}
                <p className={`meta mt-2 ${compact ? "!mt-1.5 text-[13px] leading-[1.35] lg:text-[12px]" : ""}`}>
                  <span aria-live="polite">
                    {otp.verified ? <span className="inline-flex items-center gap-1.5 font-extrabold text-ink"><Check size={15} strokeWidth={3} aria-hidden /> {fill(fm.verified, { mobile: otp.mobile })}</span>
                      : otp.error ? <span className="inline-flex items-center gap-1.5 font-bold text-ink"><CircleAlert size={15} strokeWidth={2.6} aria-hidden className="shrink-0 text-pink-shade" />{otp.error}</span>
                      : otp.sent ? fill(fm.otpSent, { mobile: otp.mobile }) : fm.otpHint}
                  </span>
                  {otp.sent && !otp.verified && (otp.wait > 0
                    ? <span> {fill(fm.resendIn, { n: otp.wait })}</span>
                    : <> <button type="button" data-press="kit-again" className="link-line font-bold" disabled={otp.pending} onClick={otp.send}>{fm.resendOtp}</button></>)}
                </p>
                <RichText text={fm.visitNote} className={`meta mt-1 ${compact ? "text-[13px] leading-[1.35] lg:text-[12px]" : ""}`} />
                <input type="hidden" name="phoneVerified" value={otp.verified ? "1" : ""} />
                <input type="hidden" name="otpProof" value={otp.proof ?? ""} />
              </>
            ) : f.role === "pincode" ? (
              <input {...common} defaultValue={undefined} inputMode="numeric" value={pincode} onChange={e => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
            ) : f.role === "city" ? (
              <>
                <input {...common} defaultValue={undefined} aria-describedby={[described, pin.note && !err && `${fid}-pin`].filter(Boolean).join(" ") || undefined} aria-busy={pin.finding || undefined}
                  value={city} onChange={e => setCity(e.target.value)} />
                <CityChoices choices={pin.choices} value={city} label={f.label} onPick={setCity} compact={compact} />
                {pin.note && !err && (
                  <p id={`${fid}-pin`} aria-live="polite" className={`meta ${compact ? "mt-1.5 text-[13px] leading-[1.35] lg:text-[12px]" : "mt-2"} ${pin.status === "notFound" || pin.status === "offline" ? "font-bold !text-ink" : ""}`}>{pin.note}</p>
                )}
              </>
            ) : (
              <input {...box} type={f.type ?? "text"} inputMode={f.type === "tel" ? "tel" : undefined} />
            )}
            {f.hint &&<p id={`${fid}-hint`} className={compact ? "meta mt-1.5 text-[13px] leading-[1.35] lg:text-[12px]" : "meta mt-2"}>{f.hint}</p>}
            {err && (
              <p id={`${fid}-err`} className="mt-2 flex items-center gap-2 text-[14px] font-bold">
                <CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{err}
              </p>
            )}
          </div>
        );
        if (role !== "address" || !otp.verified || !saved.length) return field;
        return (
          <Fragment key={f.name}>
            <div className="col-span-2">
              <label htmlFor={`${id}-saved`} className="field-label">{co.savedLabel}</label>
              <div className="relative">
                <select id={`${id}-saved`} aria-describedby={`${id}-saved-hint`} className={`field cursor-pointer appearance-none text-ellipsis !pr-12 font-bold ${compact ? "!py-[9px]" : ""}`} value={picked}
                  onChange={e => { const s = saved[Number(e.target.value)]; if (s) fillIn(s); else clearPlace(); }}>
                  {saved.map((s, i) => <option key={i} value={i}>{[s.name, s.address.replace(/\s+/g, " "), `${s.city} ${s.pincode}`].join(", ")}</option>)}
                  <option value={-1}>{co.savedNew}</option>
                </select>
                <ChevronDown aria-hidden size={20} strokeWidth={2.4} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" />
              </div>
              <p id={`${id}-saved-hint`} className={compact ? "meta mt-1.5 text-[13px] leading-[1.35] lg:text-[12px]" : "meta mt-2"}>{co.savedHint}</p>
            </div>
            {field}
          </Fragment>
        );
      })}
      <div className={`flex flex-col items-start gap-4 pt-2 sm:flex-row sm:items-center ${compact ? "col-span-2" : "sm:col-span-2"}`}>
        <button type="submit" data-press="kit-send" disabled={pending || blocked} className="btn btn-pink btn-pop max-[319px]:!px-3 max-[319px]:!text-[12px]">
          <Roll>{pending ? fm.sending : submit}</Roll> <ArrowGo />
        </button>
        {blocked ? <p className="meta">{fm.verifyToSend}</p> : note && <p className="meta">{note}</p>}
      </div>
      {fee && <p className={`text-[15px] font-semibold leading-[1.4] ${compact ? "col-span-2" : "sm:col-span-2"}`}><b className="font-extrabold">{fee.label}</b> {fee.text}</p>}
      {/* a problem that is not about one field (the site could not be reached, try again); shown here only when no field shows it */}
      {errors.form?.[0] && Object.keys(errors).every(k => k === "form") && (
        <p role="alert" className={`flex items-start gap-2 rounded-xl border-2 border-ink bg-yellow-tint p-3 text-[15px] font-bold ${compact ? "col-span-2" : "sm:col-span-2"}`}>
          <CircleAlert aria-hidden size={18} strokeWidth={2.6} className="mt-0.5 shrink-0 text-pink-shade" />{errors.form[0]}
        </p>
      )}
    </form>
  );
}
