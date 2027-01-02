"use server";

import { after } from "next/server";
import { z } from "zod";
import { shopAction } from "@/server/v1-client";
import { clientInfo } from "@/server/auth";
import { AppError, log } from "@/server/errors";
import { fieldMessage, message, visitorMessage } from "@/server/messages";
import { finishPhoneCheck, startPhoneCheck } from "@/server/otp";
import { linkVisitor } from "@/server/store";
import { OTP_PURPOSES, type OtpPurpose } from "@/server/db/schema";

export type OtpReply<T> = ({ ok: true } & T) | { ok: false; error: string };

const Mobile = z.string().regex(/^[6-9]\d{9}$/);

async function reply<T extends object>(fn: () => Promise<T>): Promise<OtpReply<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (err) {
    // the wording of every message is in Admin → Website content → Error messages
    if (err instanceof z.ZodError) return { ok: false, error: await fieldMessage(err.issues[0]?.path[0], { mobile: "badMobile", code: "otpEnter" }, "badMobile") };
    if (!(err instanceof AppError)) log("error", "otp action failed", { err: String(err) });
    return { ok: false, error: await visitorMessage(err, "somethingWrong") };
  }
}

/** Server Function: sends the OTP (a real SMS when Admin → Payments & OTP is on, otherwise the demo). */
async function requestOtpHere(mobile: unknown, purpose?: unknown) {
  return reply(async () => {
    const m = z.object({ mobile: Mobile }).parse({ mobile }).mobile;
    const { ip } = await clientInfo();
    // only for the history in Admin → Customers: anything unknown is kept as "not known"
    return startPhoneCheck(m, ip, z.enum(OTP_PURPOSES).nullable().catch(null).parse(purpose ?? null));
  });
}

/** Server Function: checks the code; the returned proof goes with the order or the sample kit request. */
async function verifyOtpHere(ticket: unknown, code: unknown) {
  return reply(async () => {
    const v = z.object({ ticket: z.string().min(1).max(2000), code: z.string().regex(/^\d{4,8}$/) }).parse({ ticket, code });
    const { proof, mobile } = await finishPhoneCheck(v.ticket, v.code);
    // a demo check proves no number
    if (mobile) after(() => linkVisitor(mobile, true));
    return { proof };
  });
}

export async function requestOtp(mobile: unknown, purpose?: OtpPurpose) {
  return shopAction("requestOtp", [mobile, purpose ?? null], requestOtpHere, async () => ({ ok: false as const, error: await message("somethingWrong") }));
}

export async function verifyOtp(ticket: unknown, code: unknown) {
  return shopAction("verifyOtp", [ticket, code], verifyOtpHere, async () => ({ ok: false as const, error: await message("somethingWrong") }));
}
