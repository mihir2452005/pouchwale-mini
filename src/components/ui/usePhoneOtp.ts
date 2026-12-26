"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { requestOtp, verifyOtp } from "@/app/otp-actions";
import { useContent } from "@/content/SiteProvider";
import { useHold, useKeep } from "@/store/keep";

const RESEND_AFTER = 30; // seconds

/**
 * Mobile number + OTP state for the shop's forms. The server decides between a real SMS (miniOrange, when
 * switched on in the admin) and the demo; `purpose` is kept with the OTP history in Admin → Customers; `proof` goes with the order or kit request so the server can check it.
 */
export function usePhoneOtp(purpose: "sign_in" | "checkout" | "form") {
  const { forms } = useContent();
  const [mobile, setMobileRaw] = useState("");
  const [code, setCode] = useState("");
  const [ticket, setTicket] = useState<string | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // an automatic update keeps the number and its OTP check, and waits for an answer that is on its way
  useHold(pending);
  useKeep(`otp-${purpose}`, () => ({ mobile, code, ticket, proof, wait }), k => {
    setMobileRaw(k.mobile); setCode(k.code); setTicket(k.ticket); setProof(k.proof); setWait(k.wait);
  });

  const mobileOk = /^[6-9]\d{9}$/.test(mobile);
  // bumped whenever the number changes: a reply for the old number must not attach its ticket or proof to the new one
  const round = useRef(0);

  const setMobile = (v: string) => {
    // a pasted "+91 98765 43210" or "098765 43210": drop the country code or leading 0, then keep 10 digits
    let d = v.replace(/\D/g, "");
    if (d.length >= 12 && d.startsWith("91")) d = d.slice(2);
    while (d.length > 10 && d.startsWith("0")) d = d.slice(1);
    if (d.length >= 12 && d.startsWith("91")) d = d.slice(2); // "0091 …"
    d = d.slice(0, 10);
    if (d === mobile) return; // an extra digit typed past the 10th changes nothing (and keeps the OTP already sent)
    round.current++;
    setMobileRaw(d);
    setTicket(null); setProof(null); setCode(""); setError(""); setWait(0);
  };

  const send = () => start(async () => {
    const mine = round.current;
    setError(""); setCode("");
    const r = await requestOtp(mobile, purpose).catch(() => null);
    if (mine !== round.current) return;
    if (!r) return setError(forms.offline);
    if (!r.ok) return setError(r.error);
    setTicket(r.ticket); setWait(RESEND_AFTER);
  });

  const verify = () => start(async () => {
    if (!ticket) return;
    const mine = round.current;
    setError("");
    const r = await verifyOtp(ticket, code).catch(() => null);
    if (mine !== round.current) return;
    if (!r) return setError(forms.offline);
    if (!r.ok) return setError(r.error);
    setProof(r.proof);
  });

  /** The server did not accept the proof (expired, or the sign-in failed): back to "Send OTP" for the same number, with `why` shown. */
  const reverify = (why: string) => {
    round.current++;
    setTicket(null); setProof(null); setCode(""); setWait(0); setError(why);
  };

  return {
    reverify, mobile, setMobile, mobileOk, code, setCode: (v: string) => setCode(v.replace(/\D/g, "").slice(0, 8)),
    sent: ticket !== null, verified: proof !== null, proof, error, pending, wait,
    canVerify: code.length >= 4, send, verify,
  };
}
