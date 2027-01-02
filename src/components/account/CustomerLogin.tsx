"use client";

import RichText from "@/content/RichText";
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Smartphone } from "lucide-react";
import { useContent, useFill } from "@/content/SiteProvider";
import { useHold } from "@/store/keep";
import { usePhoneOtp } from "@/components/ui/usePhoneOtp";
import { customerLogin } from "@/app/account-actions";

/**
 * Sign in to "Your orders" with the mobile number and an OTP: no password. As soon as the OTP is verified the
 * customer is signed in and the page shows their orders.
 */
export default function CustomerLogin({ open }: { open: boolean }) {
  const { account: t, forms: fm, messages } = useContent();
  const fill = useFill();
  const router = useRouter();
  const otp = usePhoneOtp("sign_in");
  const [signing, start] = useTransition();
  useHold(signing);

  // the OTP was verified: sign in with its proof, then show the orders
  useEffect(() => {
    if (!otp.proof) return;
    start(async () => {
      const r = await customerLogin(otp.mobile, otp.proof).catch(() => null);
      // not signed in: unlock the form and offer a new OTP, with the reason shown
      if (!r) return otp.reverify(fm.offline);
      if (!r.ok) return otp.reverify(r.error);
      router.refresh();
    });
  }, [otp.proof]); // eslint-disable-line react-hooks/exhaustive-deps -- only when a new proof arrives

  // ready to type, without the page jumping past its heading on short laptop screens
  const mobileField = useRef<HTMLInputElement>(null);
  useEffect(() => mobileField.current?.focus({ preventScroll: true }), []);

  const problem = otp.error;

  return (
    <div className="stamp mx-auto max-w-[560px] p-6 md:p-10">
      <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-ink bg-yellow"><Smartphone size={26} strokeWidth={2.4} aria-hidden /></span>
      <h2 className="pw-h3 mt-5">{t.signInTitle}</h2>
      <p className="mt-2 text-[16px] font-semibold leading-[1.5] text-fg2">{fill(t.signInLead)}</p>

      {!open ? (
        <p role="status" className="mt-6 flex items-start gap-2 rounded-xl border-2 border-ink bg-yellow-tint p-4 text-[15px] font-bold">
          <CircleAlert aria-hidden size={18} strokeWidth={2.6} className="mt-0.5 shrink-0 text-pink-shade" />{fill(messages.loginOff)}
        </p>
      ) : (
        <form data-kept className="mt-6 grid gap-4" onSubmit={e => { e.preventDefault(); if (otp.sent && otp.canVerify) otp.verify(); else if (otp.mobileOk) otp.send(); }}>
          <label>
            <span className="field-label">{t.mobileLabel}</span>
            <span className="flex gap-2">
              <span className="field !w-auto shrink-0 font-bold">+91</span>
              <input className="field tabular-nums" inputMode="numeric" autoComplete="tel-national" placeholder={fm.mobilePlaceholder}
                value={otp.mobile} onChange={e => otp.setMobile(e.target.value)} disabled={otp.verified} ref={mobileField} />
            </span>
          </label>

          {!otp.sent ? (
            <button className="btn btn-pink btn-pop justify-self-start" disabled={!otp.mobileOk || otp.pending}>{otp.pending ? fm.sending : fm.sendOtp}</button>
          ) : (
            <>
              <label>
                <span className="field-label">{fm.otpLabel}</span>
                <span className="flex gap-2">
                  <input className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder={fm.otpPlaceholder}
                    value={otp.code} onChange={e => otp.setCode(e.target.value)} disabled={otp.verified} autoFocus />
                  <button className="btn btn-ink shrink-0" disabled={!otp.canVerify || otp.pending || otp.verified || signing}>
                    {otp.pending ? fm.checking : signing ? t.signingIn : fm.verify}
                  </button>
                </span>
              </label>
              {/* only the status is announced: the resend countdown ticks every second and stays out of the live region */}
              <p className="meta">
                <span aria-live="polite">
                  {otp.verified
                    ? <span className="inline-flex items-center gap-1.5 font-extrabold text-ink"><Check size={15} strokeWidth={3} aria-hidden /> {fill(fm.verified, { mobile: otp.mobile })}</span>
                    : fill(fm.otpSent, { mobile: otp.mobile })}
                </span>
                {!otp.verified && <>{" "}
                  {otp.wait > 0 ? fill(fm.resendIn, { n: otp.wait })
                    : <button type="button" className="link-line font-bold" disabled={otp.pending} onClick={otp.send}>{fm.resendOtp}</button>}</>}
              </p>
            </>
          )}

          {problem && (
            <p role="alert" className="flex items-center gap-2 text-[15px] font-bold">
              <CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{problem}
            </p>
          )}
          <p className="meta border-t-2 border-ink/10 pt-4">{fill(t.signInNote)}</p>
          <RichText text={fm.visitNote} className="meta" />
        </form>
      )}
    </div>
  );
}
