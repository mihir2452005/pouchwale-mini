"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CircleAlert, Lock, X } from "lucide-react";
import { confirmPayment, placeOrder, quoteCart } from "@/app/actions";
import { savedDetails } from "@/app/account-actions";
import type { SavedDetails } from "@/server/customer";
import { inr } from "@/lib/catalog";
import { payWithRazorpay } from "./razorpay";
import { orderAttempt, useCart } from "@/store/cart";
import { lockScroll, scrollToId } from "@/components/layout/SmoothScroll";
import { useFull } from "@/store/full";
import { closeCheckout, useCheckoutOpen } from "@/store/ui";
import { setCheckoutStep } from "@/store/journey";
import { pressed } from "@/store/presses";
import OrderCard from "@/components/account/OrderCard";
import ArtworkUpload from "@/components/artwork/ArtworkUpload";
import { usePhoneOtp } from "@/components/ui/usePhoneOtp";
import { usePincodeCity } from "@/components/ui/usePincodeCity";
import CityChoices from "@/components/ui/CityChoices";
import { useContent, useFill, useNames, useSiteVersion } from "@/content/SiteProvider";
import RichText from "@/content/RichText";
import { useHold, useKeep } from "@/store/keep";
import { isValidGstin } from "@/lib/gstin";

/** The four things the customer must accept before paying: each has its own required tick box (wording from Admin → Website content). */
const POINT_IDS = ["colour", "qty", "extras", "cancel"] as const;
type Ack = (typeof POINT_IDS)[number];
const NONE: Record<Ack, boolean> = { colour: false, qty: false, extras: false, cancel: false };
const EMPTY: SavedDetails = { name: "", email: "", address: "", city: "", pincode: "", gst: "" };
/** The same delivery details? The email is left out: it can change without it being another address. */
const sameDetails = (a: SavedDetails, b: SavedDetails) => (["name", "address", "city", "pincode", "gst"] as const).every(k => a[k].trim() === b[k].trim());
type Started = Extract<Awaited<ReturnType<typeof placeOrder>>, { mode: "razorpay" }>;


/**
 * Checkout: a full-screen panel that slides up over the page (from the cart, the account icon or any #checkout link),
 * so the three slides stay one screen each. What the customer types stays put if they close it and come back.
 * Once paid, the order and its tracking show right here.
 * Mobile login, delivery address and the four confirmations; the order moves only after the payment is verified on our server.
 */
export default function Checkout() {
  const { items, orders, ready, clear, saveOrder } = useCart();
  const panel = useRef<HTMLElement>(null);
  const version = useSiteVersion();
  const { checkout: t, forms: fm, messages: msg } = useContent();
  const fill = useFill();
  const { describe, pcs } = useNames();
  // said before the customer fills in everything; our server decides when they pay (an order already started may still be paid)
  const booked = useFull(), full = items.find(i => booked.includes(i.qty));
  const POINTS = POINT_IDS.map((id, i) => ({ id, text: fill(t.points[i]?.text ?? "") }));
  const [placedId, setPlacedId] = useState<string | null>(null);
  const placed = orders.find(o => o.id === placedId);
  // mobile + OTP: a real SMS once switched on in Admin → Payments & OTP, otherwise the demo
  const otp = usePhoneOtp("checkout");
  const { mobile, verified } = otp;
  const [form, setForm] = useState(EMPTY);
  const pin = usePincodeCity(form.pincode, form.city, city => setForm(f => ({ ...f, city })));
  // a returning customer: once the OTP proves the number is theirs, the latest details they ordered with fill the empty
  // form, and the dropdown offers the others
  const [saved, setSaved] = useState<SavedDetails[]>([]);
  const fillIn = (d: SavedDetails) => { pin.keepCity(); setForm(f => ({ ...d, email: d.email || f.email })); };
  const onSaved = useEffectEvent((list: SavedDetails[]) => {
    setSaved(list);
    if (list.length && Object.values(form).every(v => !v.trim())) fillIn(list[0]);
  });
  useEffect(() => {
    if (!otp.proof) return;
    let live = true;
    savedDetails(otp.mobile, otp.proof).then(list => { if (live) onSaved(list); }, () => {});
    return () => { live = false; };
  }, [otp.proof, otp.mobile]);
  const picked = saved.findIndex(s => sameDetails(s, form));
  /** Another number may be another person: the details that came with this one go too (typed ones stay). */
  const changeNumber = () => { if (picked >= 0) setForm(EMPTY); setSaved([]); otp.setMobile(""); };
  const [acks, setAcks] = useState(NONE);
  // the customer ticks this: a box ticked for them is not consent
  const [whatsapp, setWhatsapp] = useState(false);
  const agreed = POINTS.every(p => acks[p.id]);
  const left = POINTS.filter(p => !acks[p.id]).length;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // a new design added after an order: the thank-you screen gives way to a fresh checkout
  const [hadItems, setHadItems] = useState(items.length > 0);
  if ((items.length > 0) !== hadItems) {
    setHadItems(items.length > 0);
    if (items.length > 0 && placedId) { setPlacedId(null); setError(""); }
  }
  // the amount to pay, priced on the server, shown before Razorpay opens (null while it loads or if it failed)
  const sig = JSON.stringify([version, ...items.map(({ product, finish, size, qty, variants }) => [product, finish, size, qty, variants ?? 1])]);
  const [quoted, setQuoted] = useState<{ for: string; total: number | null } | null>(null);
  const [asked, setAsked] = useState(0);
  const total = quoted?.for === sig ? quoted.total : null;

  const gstOk = form.gst === "" || isValidGstin(form.gst);
  // flag a wrong number only once all 15 characters are in
  const gstBad = form.gst.length === 15 && !gstOk;
  // optional: only checked when given (where the order confirmation email goes)
  const emailOk = form.email.trim() === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim());
  const addressOk = gstOk && emailOk && form.name.length > 1 && form.address.length > 9 && form.city.trim().length > 1 && /^\d{6}$/.test(form.pincode);
  const canPay = verified && addressOk && agreed && items.length > 0;
  // which box of the address still needs something, by its own label
  const lacks = form.name.length <= 1 ? t.nameLabel : !emailOk ? t.emailLabel : form.address.length <= 9 ? t.addressLabel : !/^\d{6}$/.test(form.pincode) ? t.pincodeLabel : form.city.trim().length <= 1 ? t.cityLabel : t.gstLabel;
  const missing = !verified ? t.needMobile : !addressOk ? `${t.needAddress} (${lacks})` : !agreed ? t.needTicks : "";

  // an order waiting for its Razorpay payment: paying again reuses it, unless the cart or details changed
  const [started, setStarted] = useState<{ key: string; order: Started } | null>(null);

  // where the customer is, for Admin → Customers: the first part that still needs something
  const step = placed ? "thanks" : !items.length ? "cart" : pending && started ? "pay" : !verified ? "mobile" : !addressOk ? "address" : "confirm";
  useEffect(() => setCheckoutStep(step), [step]);

  // the four points changed while the page was open (an update): ticks given to the old wording don't count for the new
  const wording = JSON.stringify(POINTS.map(p => p.text));
  const [ticked, setTicked] = useState(wording);
  if (ticked !== wording) { setTicked(wording); setAcks(NONE); }

  // an automatic update of the page keeps everything entered here, and never happens in the middle of paying
  useHold(pending);
  useKeep("checkout", () => ({ form, acks, wording, whatsapp, placedId, started, error: placedId ? error : "", y: panel.current?.scrollTop ?? 0 }), k => {
    pin.keepCity();
    setForm({ ...EMPTY, ...k.form });
    if (k.wording === wording) setAcks({ ...NONE, ...k.acks });
    setWhatsapp(k.whatsapp); setPlacedId(k.placedId); setStarted(k.started); setError(k.error);
    setTimeout(() => panel.current?.scrollTo(0, k.y), 120);
  });

  const done = (r: { id: string; total: number; placedAt: string; artworkPass?: string }) => {
    saveOrder({ id: r.id, total: r.total, placedAt: r.placedAt, items, mobile, artworkPass: r.artworkPass });
    clear();
    setStarted(null);
    setPlacedId(r.id);
    setTimeout(() => panel.current?.scrollTo({ top: 0, behavior: "smooth" }), 60);
  };

  const pay = () => start(async () => {
    setError("");
    const input = { items: items.map(({ product, finish, size, qty, variants, artworkName }) => ({ product, finish, size, qty, variants: variants ?? 1, ...(artworkName ? { artworkName } : {}) })), mobile, ...form, email: form.email.trim(), acks, whatsapp: t.whatsappOptIn ? whatsapp : true, otpProof: otp.proof ?? undefined,
      attempt: orderAttempt(), ...(total !== null && { shownTotal: total }) };
    const key = JSON.stringify([input.items, mobile, form]);
    let order = started?.key === key ? started.order : null;
    if (!order) {
      const res = await placeOrder(input).catch(() => null);
      if (!res) return setError(fm.offline);
      if (!res.ok) {
        // the OTP check ran out (over 2 hours): the mobile step opens again with the message, the address stays as typed
        if ("reverify" in res && res.reverify) {
          otp.reverify(res.error);
          return panel.current?.scrollTo({ top: 0, behavior: "smooth" });
        }
        // the prices were just changed: show the new total before anything is paid
        if ("repriced" in res && res.repriced) { setQuoted(null); setAsked(n => n + 1); }
        return setError(res.error);
      }
      // payments switched off in the admin (demo order, no money taken), or this exact order was already paid
      if (res.mode !== "razorpay") return done(res);
      order = res;
      setStarted({ key, order });
    }
    // Razorpay's own window; the order is marked paid only after our server checks the signature
    const outcome = await payWithRazorpay({
      ...order.razorpay, code: order.id, mobile, name: form.name,
      shopName: t.payName, description: fill(t.payDescription, { id: order.id }), failedReason: t.payFailedReason,
    }).catch(() => null);
    if (!outcome) return setError(t.payWindowFailed);
    if ("closed" in outcome) return setError(fill(t.payNotFinished, { id: order.id }));
    if ("failed" in outcome) return setError(fill(t.payFailed, { reason: outcome.failed, id: order.id }));
    const confirmed = await confirmPayment({ code: order.id, mobile, ...outcome.paid }).catch(() => null);
    // Razorpay says it is paid but our site could not be told (yet): the order is the customer's, so it is saved on this
    // device and the cart emptied (no paying twice), with the message on the thank-you screen
    if (!confirmed || (!confirmed.ok && "paidPending" in confirmed && confirmed.paidPending)) {
      const why = confirmed && !confirmed.ok ? confirmed.error : fill(t.payUnconfirmed, { id: order.id });
      done(order);
      return setError(why);
    }
    if (!confirmed.ok) return setError(confirmed.error);
    done(confirmed);
  });

  // the panel: lock the page behind it, Escape closes it, and focus goes in and comes back out
  const open = useCheckoutOpen();
  // the panel's contents are built the first time it opens (and kept after), so the closed panel's
  // headings and form labels are not part of the page that search engines read
  const [built, setBuilt] = useState(false);
  if (open && !built) setBuilt(true);
  useEffect(() => {
    if (!open || !items.length) return;
    let stale = false;
    quoteCart(items.map(({ product, finish, size, qty, variants }) => ({ product, finish, size, qty, variants: variants ?? 1 })))
      .then(q => { if (!stale) setQuoted({ for: sig, total: q.lines.every(Boolean) ? q.total : null }); }, () => { if (!stale) setQuoted({ for: sig, total: null }); });
    return () => { stale = true; };
    // sig stands for items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sig, asked]);
  // the phone's Back button closes this panel, instead of leaving the site with everything typed here
  useEffect(() => {
    if (!open) return;
    if (!history.state?.pwCheckout) history.pushState({ pwCheckout: true }, "", location.href);
    const onBack = () => { if (!history.state?.pwCheckout) closeCheckout(); };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    lockScroll(true);
    panel.current?.scrollTo(0, 0);
    const f = window.setTimeout(() => panel.current?.focus({ preventScroll: true }), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeCheckout();
      // keep Tab inside the panel: the page behind it is covered
      if (e.key !== "Tab" || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])")]
        .filter(el => el.offsetParent !== null);
      if (!all.length) return;
      const first = all[0], last = all[all.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !panel.current.contains(at))) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(f);
      document.removeEventListener("keydown", onKey);
      lockScroll(false);
      if (location.hash === "#checkout") history.replaceState(null, "", location.pathname + location.search);
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  return (
    <section id="checkout" data-kept ref={panel} role="dialog" aria-modal="true" aria-label={t.title} tabIndex={-1} data-scroll-box inert={!open}
      className={`fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-white outline-none transition-[transform,visibility] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${open ? "visible translate-y-0" : "invisible translate-y-full"}`}>
      {built && <>
      <div className="sticky top-0 z-10 border-b-2 border-ink bg-white">
        <div className="container-pw flex h-[64px] items-center justify-between gap-4">
          <button type="button" onClick={() => scrollToId("order")} className="link-action"><ArrowLeft size={18} strokeWidth={2.6} aria-hidden /> {t.backLabel}</button>
          <button type="button" onClick={closeCheckout} aria-label={t.closeLabel}
            className="grid h-11 w-11 place-items-center rounded-full border-2 border-ink bg-white transition-colors hover:bg-yellow">
            <X size={20} strokeWidth={2.6} aria-hidden />
          </button>
        </div>
      </div>
      <div className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-7 pt-8 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">{t.chip}</p>
          <h2 className="pw-mega mt-4 text-white max-sm:!text-[40px] md:mt-5">{t.title}</h2>
          <p className="mt-3 max-w-[60ch] text-[16px] font-bold leading-[1.45] md:mt-5 md:text-[20px]">{fill(t.lead)}</p>
        </div>
      </div>
      {placed ? (
        <div className="container-pw pb-24 pt-10 md:pt-14">
          <p className="pw-h2">{t.thanksTitle}</p>
          {error && <p role="alert" className="mt-4 max-w-[60ch] rounded-xl border-2 border-ink bg-yellow-tint p-4 text-[15px] font-bold">{error}</p>}
          <p className="lead mt-3 max-w-[60ch]">{fill(t.thanksBody)}</p>
          <div className="mt-8"><ArtworkUpload code={placed.id} pass={placed.artworkPass} look={placed.items[0]} /></div>
          <div className="mt-8"><OrderCard order={placed} defaultOpen /></div>
          <Link href="/account" onClick={closeCheckout} className="link-action mt-6 inline-flex">{t.allOrders} <ArrowRight size={18} strokeWidth={2.6} aria-hidden /></Link>
        </div>
      ) : ready && !items.length ? (
        <div className="container-pw pb-16 pt-8 md:pb-24 md:pt-14">
          <div className="stamp flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between md:p-8">
            <div>
              <p className="pw-h3">{t.emptyTitle}</p>
              <p className="mt-2 text-[16px] font-semibold text-fg2">{fill(t.emptyBody)}</p>
            </div>
            <button type="button" onClick={() => scrollToId("order")} className="btn btn-pink shrink-0">{t.emptyButton}</button>
          </div>
        </div>
      ) : (
      <div className="container-pw grid grid-cols-[minmax(0,1fr)] gap-8 pb-24 pt-10 md:pt-14 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div className="space-y-6">
          {/* 1. Mobile + OTP */}
          <Panel n={1} title={t.step1} done={verified}>
            {verified ? (
              <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[16px] font-semibold">{fill(fm.verified, { mobile })}
                <button type="button" className="link-line font-bold" onClick={changeNumber}>{fm.changeNumber}</button></p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-4">
                  <label className="min-w-[min(220px,100%)] flex-1">
                    <span className="field-label">{t.mobileLabel}</span>
                    <input className="field" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={16} placeholder={fm.mobilePlaceholder} value={mobile}
                      onChange={e => otp.setMobile(e.target.value)} />
                  </label>
                  {!otp.sent && <button type="button" data-press="mobile-otp" className="btn btn-yellow" disabled={!otp.mobileOk || otp.pending} onClick={otp.send}>{otp.pending ? fm.sending : fm.sendOtp}</button>}
                </div>
                <AnimatePresence>
                  {otp.sent && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="flex flex-wrap items-end gap-4 pt-4">
                        <label className="w-[200px]">
                          <span className="field-label">{fm.otpLabel}</span>
                          <input className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp.code}
                            onChange={e => otp.setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && otp.canVerify) { pressed("mobile-verify"); otp.verify(); } }} />
                        </label>
                        <button type="button" data-press="mobile-verify" className="btn btn-ink" disabled={!otp.canVerify || otp.pending} onClick={otp.verify}>{otp.pending ? fm.checking : fm.verify}</button>
                      </div>
                      <p className="meta mt-3" aria-live="polite">
                        {fill(fm.otpSentCheckout, { mobile })}{" "}
                        {otp.wait > 0 ? fill(fm.resendIn, { n: otp.wait }) : <button type="button" data-press="mobile-again" className="link-line font-bold" disabled={otp.pending} onClick={otp.send}>{fm.resendOtp}</button>}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
                <RichText text={fm.visitNote} className="meta mt-3" />
                {otp.error && (
                  <p role="alert" className="mt-3 flex items-center gap-2 text-[14px] font-bold">
                    <CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{otp.error}
                  </p>
                )}
              </>
            )}
          </Panel>

          {/* 2. Delivery */}
          <Panel n={2} title={t.step2} done={addressOk}>
            <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
              {verified && saved.length > 0 && (
                <label className="sm:col-span-2"><span className="field-label">{t.savedLabel}</span>
                  <select className="field cursor-pointer text-ellipsis font-bold" aria-describedby="saved-note" value={picked}
                    onChange={e => { const s = saved[Number(e.target.value)]; if (s) fillIn(s); else setForm(f => ({ ...f, address: "", city: "", pincode: "" })); }}>
                    {saved.map((s, i) => <option key={i} value={i}>{[s.name, s.address.replace(/\s+/g, " "), `${s.city} ${s.pincode}`].join(", ")}</option>)}
                    <option value={-1}>{t.savedNew}</option>
                  </select>
                  <span id="saved-note" className="mt-2 block text-[13px] font-semibold text-fg2">{t.savedHint}</span></label>
              )}
              <label className="sm:col-span-2"><span className="field-label">{t.nameLabel}</span>
                <input className="field" autoComplete="organization" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
              {t.emailLabel && (
                <label className="sm:col-span-2"><span className="field-label">{t.emailLabel} <span className="normal-case tracking-normal">{fm.optional}</span></span>
                  <input className={`field ${emailOk ? "" : "!border-pink-shade"}`} type="email" inputMode="email" autoComplete="email" maxLength={200} aria-invalid={!emailOk || undefined} aria-describedby="email-note"
                    value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                  <span id="email-note" className={`mt-2 block text-[13px] font-semibold ${emailOk ? "text-fg2" : "font-bold text-pink-shade"}`}>{emailOk ? t.emailHint : msg.badEmail}</span></label>
              )}
              <label className="sm:col-span-2"><span className="field-label">{t.addressLabel}</span>
                <textarea className="field min-h-[96px]" autoComplete="street-address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} /></label>
              {/* pincode first: the city fills itself in from it */}
              <label><span className="field-label">{t.pincodeLabel}</span>
                <input className="field" inputMode="numeric" autoComplete="postal-code" maxLength={12} value={form.pincode} onChange={e => setForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) }))} /></label>
              <div>
                <label><span className="field-label">{t.cityLabel}</span>
                  <input className="field" autoComplete="address-level2" value={form.city} aria-describedby="city-note" aria-busy={pin.finding || undefined}
                    onChange={e => setForm(f => ({ ...f, city: e.target.value }))} /></label>
                <CityChoices choices={pin.choices} value={form.city} label={t.cityLabel} onPick={city => setForm(f => ({ ...f, city }))} />
                <span id="city-note" aria-live="polite" className={`mt-2 block text-[13px] font-semibold ${pin.status === "notFound" || pin.status === "offline" ? "font-bold text-pink-shade" : "text-fg2"}`}>{pin.note}</span>
              </div>
              <label className="sm:col-span-2"><span className="field-label">{t.gstLabel} <span className="normal-case tracking-normal">{fm.optional}</span></span>
                <input className={`field uppercase ${gstBad ? "!border-pink-shade" : ""}`} maxLength={15} placeholder={t.gstPlaceholder} aria-invalid={gstBad || undefined} aria-describedby="gst-note"
                  value={form.gst} onChange={e => setForm(f => ({ ...f, gst: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "") }))} />
                <span id="gst-note" className={`mt-2 block text-[13px] font-semibold ${gstBad ? "font-bold text-pink-shade" : "text-fg2"}`}>
                  {gstBad ? t.gstError
                    : !gstOk ? fill(t.gstCount, { n: form.gst.length })
                    : t.gstHint}
                </span></label>
            </div>
          </Panel>

          {/* 3. Terms */}
          <Panel n={3} title={t.step3} done={agreed}>
            {/* required: payment stays locked until all four are ticked (and the server rejects orders without them) */}
            <fieldset className="grid gap-3">
              <legend className="sr-only">{t.ticksLegend}</legend>
              {POINTS.map(p => (
                <label key={p.id} className={`flex cursor-pointer gap-4 rounded-xl border-2 bg-white p-4 text-[15px] font-semibold leading-[1.5] transition-colors has-[:checked]:bg-yellow-tint ${!acks[p.id] && verified && addressOk ? "border-pink shadow-[4px_4px_0_0_var(--pw-pink)]" : "border-ink"}`}>
                  <input type="checkbox" required aria-required="true" aria-describedby="terms-note" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]"
                    checked={acks[p.id]} onChange={e => setAcks(a => ({ ...a, [p.id]: e.target.checked }))} />
                  <span>{p.text} <span aria-hidden className="text-pink-shade">*</span></span>
                </label>
              ))}
            </fieldset>
            <p id="terms-note" className={`mt-3 text-[14px] font-bold ${agreed ? "text-fg2" : "text-pink-shade"}`}>
              {agreed ? t.ticksDone : left < 4 ? fill(t.ticksLeft, { left }) : t.ticksNeeded}
            </p>
            {t.liabilityNote && <p className="mt-4 rounded-xl border-2 border-ink bg-yellow-tint p-4 text-[14px] font-semibold leading-[1.5]">{fill(t.liabilityNote)}</p>}
            {t.whatsappOptIn && (
              <label className="mt-4 flex cursor-pointer gap-4 rounded-xl border-2 border-dashed border-ink bg-white p-4 text-[15px] font-semibold leading-[1.5]">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]" checked={whatsapp} onChange={e => setWhatsapp(e.target.checked)} />
                <span>{fill(t.whatsappOptIn)}</span>
              </label>
            )}
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-[104px] lg:self-start">
          <div className="stamp border-[3px] p-6 shadow-[8px_8px_0_0_var(--pw-ink)] md:p-8">
            <h3 className="pw-h3">{t.summaryTitle}</h3>
            <ul className="mt-4 divide-y-2 divide-ink">
              {items.map(i => <li key={i.key} className="py-3 text-[16px] font-bold">{describe(i)}</li>)}
              {items.length > 0 && <li className="flex items-baseline justify-between gap-4 py-3"><span className="text-[14px] font-bold text-fg2">{t.summaryTotal}</span>
                <span className="h-display text-[24px] tabular-nums">{total !== null ? inr(total) : "-"}</span></li>}
              {!items.length && <li className="py-3 text-[16px] font-semibold">{t.nothingYet} <button type="button" onClick={() => scrollToId("order")} className="font-bold underline underline-offset-4">{t.designAbove}</button></li>}
            </ul>
            <button data-press="confirm-pay" className="btn btn-pink btn-pop mt-6 w-full max-[374px]:!px-3 max-[319px]:!px-2 max-[319px]:!text-[12px]" disabled={!canPay || pending} onClick={pay}>
              <Lock size={18} strokeWidth={2.6} className="shrink-0" /> {pending ? t.placing : t.pay}
            </button>
            {error
              ? <p role="alert" className="mt-3 text-[14px] font-bold text-pink-shade">{error}</p>
              : full ? <p role="status" className="mt-3 text-[14px] font-bold text-pink-shade">{fill(msg.qtyFull, { qty: pcs(full.qty) })}</p>
              : missing && items.length > 0 && <p className="meta mt-3">{missing}</p>}
          </div>
        </aside>
      </div>
      )}
      </>}
    </section>
  );
}

function Panel({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className={`stamp p-6 md:p-8 ${done ? "!bg-yellow-tint" : ""}`}>
      <div className="mb-6 flex items-center gap-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink text-[16px] font-extrabold transition-colors ${done ? "bg-pink text-white" : "bg-yellow"}`}>
          {done ? <Check size={16} strokeWidth={3} /> : n}
        </span>
        <h3 className="pw-h4">{title}</h3>
      </div>
      {children}
    </section>
  );
}
