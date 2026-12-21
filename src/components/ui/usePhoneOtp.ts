"use client";

import { useEffect, useState, useTransition } from "react";
import { requestOtp, verifyOtp } from "@/app/otp-actions";
import { useContent } from "@/content/SiteProvider";

const RESEND_AFTER = 30; // seconds

/**
 * Mobile number + OTP state for the shop's forms. The server decides between a real SMS (miniOrange, when
 * switched on in the admin) and the demo; `proof` goes with the order or kit request so the server can check it.
 */
export function usePhoneOtp() {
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

  const mobileOk = /^[6-9]\d{9}$/.test(mobile);

  const setMobile = (v: string) => {
    setMobileRaw(v.replace(/\D/g, "").slice(0, 10));
    setTicket(null); setProof(null); setCode(""); setError("");
  };

  const send = () => start(async () => {
    setError(""); setCode("");
    const r = await requestOtp(mobile).catch(() => null);
    if (!r) return setError(forms.offline);
    if (!r.ok) return setError(r.error);
    setTicket(r.ticket); setWait(RESEND_AFTER);
  });

  const verify = () => start(async () => {
    if (!ticket) return;
    setError("");
    const r = await verifyOtp(ticket, code).catch(() => null);
    if (!r) return setError(forms.offline);
    if (!r.ok) return setError(r.error);
    setProof(r.proof);
  });

  /** The server no longer accepts the proof (it is over 2 hours old): back to "Send OTP" for the same number, with `why` shown. */
  const reverify = (why: string) => {
    setTicket(null); setProof(null); setCode(""); setWait(0); setError(why);
  };

  return {
    reverify, mobile, setMobile, mobileOk, code, setCode: (v: string) => setCode(v.replace(/\D/g, "").slice(0, 8)),
    sent: ticket !== null, verified: proof !== null, proof, error, pending, wait,
    canVerify: code.length >= 4, send, verify,
  };
}
