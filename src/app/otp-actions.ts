"use server";

import { z } from "zod";
import { clientInfo } from "@/server/auth";
import { AppError, log } from "@/server/errors";
import { finishPhoneCheck, startPhoneCheck } from "@/server/otp";

export type OtpReply<T> = ({ ok: true } & T) | { ok: false; error: string };

const Mobile = z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number.");

async function reply<T extends object>(fn: () => Promise<T>): Promise<OtpReply<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (err) {
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? "Check the number." };
    if (err instanceof AppError) return { ok: false, error: err.message };
    log("error", "otp action failed", { err: String(err) });
    return { ok: false, error: "Something went wrong. Try again in a minute." };
  }
}

/** Server Function: sends the OTP (a real SMS when Admin → Payments & OTP is on, otherwise the demo). */
export async function requestOtp(mobile: unknown) {
  return reply(async () => {
    const m = Mobile.parse(mobile);
    const { ip } = await clientInfo();
    return startPhoneCheck(m, ip);
  });
}

/** Server Function: checks the code; the returned proof goes with the order or the sample kit request. */
export async function verifyOtp(ticket: unknown, code: unknown) {
  return reply(async () => {
    const v = z.object({ ticket: z.string().min(1).max(2000), code: z.string().regex(/^\d{4,8}$/, "Enter the OTP from the SMS.") }).parse({ ticket, code });
    return finishPhoneCheck(v.ticket, v.code);
  });
}
