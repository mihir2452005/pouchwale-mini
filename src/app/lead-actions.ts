"use server";

import { z } from "zod";
import { bridged } from "@/server/bridge";
import { sendAdminToLogin, shopClosedHere, viaV1 } from "@/server/v1-client";
import { after } from "next/server";
import { CALLBACK_TOPICS } from "@/lib/forms";
import { createLead, trackStep } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit, visitorLimit } from "@/server/rate-limit";
import { limit } from "@/server/limits";
import { AppError, log } from "@/server/errors";
import { message, visitorMessage, type MessageKey } from "@/server/messages";
import { mailKitRequested } from "@/server/customer-mail";
import { isPhoneProven, isPhoneVerified, shopOtpConfig } from "@/server/otp";
import { hasDatabase } from "@/server/db";
import { sha256 } from "@/server/crypto";
import { adminLink, leadMail, tellTeam } from "@/server/team-mail";

// accepts "+91 98765 43210", "098765-43210" or "9876543210"
const phone = z.string()
  .transform(s => s.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/));

const SCHEMAS = {
  callback: z.object({
    name: z.string().trim().min(2).max(120),
    phone,
    topic: z.enum(CALLBACK_TOPICS),
    message: z.string().trim().max(2000).optional(),
  }),
  // free sample kit: where to post it
  sampleKit: z.object({
    name: z.string().trim().min(2).max(120),
    phone,
    email: z.email(),
    address: z.string().trim().min(10).max(400),
    city: z.string().trim().min(2).max(80),
    pincode: z.string().trim().regex(/^\d{6}$/),
    product: z.string().trim().max(200).optional(),
    phoneVerified: z.literal("1"),
  }),
};

/** Which message (Admin → Website content → Error messages) each field shows when it is not right. */
const FIELD_MESSAGES: Record<string, MessageKey> = {
  name: "needName", phone: "badMobile", topic: "pickTopic", email: "badEmail", address: "badAddress",
  city: "badCity", pincode: "badPincode", phoneVerified: "verifyMobile",
};

export type LeadKind = keyof typeof SCHEMAS;
export type LeadState =
  | { status: "idle" }
  | { status: "ok"; ref: string }
  /** `reverify`: the OTP proof was not accepted (expired), so the form shows "Send OTP" again for the number */
  | { status: "error"; errors: Record<string, string[] | undefined>; reverify?: boolean };

/**
 * Server Function behind the enquiry forms (the free sample kit, and the call-back form if it is used again):
 * validated, rate limited, then saved as an enquiry (Admin → Enquiries) and linked to the customer with that mobile.
 * Problems are reported on the mobile-number field, because the form shows its messages under each field.
 */
async function submitLeadHere(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!Object.hasOwn(SCHEMAS, kind)) return { status: "error", errors: { form: [await message("checkDetails")] } };
  const schema: z.ZodType = SCHEMAS[kind]; // the forms differ, the handling does not
  const parsed = schema.safeParse(Object.fromEntries(data));
  if (!parsed.success) {
    const fields = Object.keys(z.flattenError(parsed.error).fieldErrors);
    const errors = Object.fromEntries(await Promise.all(fields.map(async f => [f, [await message(FIELD_MESSAGES[f] ?? "checkDetails")]] as [string, string[]])));
    return { status: "error", errors };
  }
  const d = parsed.data as Record<string, string | undefined>;
  if (!hasDatabase()) {
    // No database and no bridge to v1: on the internet that is a misconfiguration, so the visitor gets an error
    // instead of a reference for a request nobody will ever see.
    if (process.env.NODE_ENV === "production") {
      log("error", "submitLead: no database and no bridge to v1; request refused (check LIVE_SOURCE_URL and BRIDGE_SECRET)", { kind });
      const text = await message("leadFailed");
      return { status: "error", errors: { form: [text], phone: [text] } };
    }
    // a developer's computer without a database: checked, then answered with a reference; nothing is stored
    return { status: "ok", ref: `PWM-${kind === "sampleKit" ? "KIT" : "CB"}-${Math.floor(10000 + Math.random() * 90000)}` };
  }
  try {
    // the sample kit needs a verified mobile: a signed proof from the OTP check (once OTP is switched on in the admin)
    if (kind === "sampleKit" && !(await isPhoneVerified(d.phone!, data.get("otpProof")?.toString()))) {
      return { status: "error", errors: { phone: [await message("verifyAgain")] }, reverify: true };
    }
    // a call-back needs no OTP form, but once OTP is on its number must be checked too
    if (kind === "callback" && (await shopOtpConfig()) && !(await isPhoneVerified(d.phone!, data.get("otpProof")?.toString()))) {
      return { status: "error", errors: { phone: [await message("verifyAgain")] }, reverify: true };
    }
    const { ip } = await clientInfo();
    await visitorLimit(`lead:${ip}`, limit("LEADS_PER_VISITOR"), 600);
    // per number and for the whole shop per day, so strangers' numbers can't flood the list and the team's inbox
    await visitorLimit(`lead:mobile:${kind}:${sha256(d.phone!)}`, limit("LEADS_PER_MOBILE"), 86400);
    await rateLimit(`lead:all:${kind}`, Math.max(1, Number(process.env.LEADS_PER_DAY) || 100), 86400);
    const lead = await createLead({
      kind, name: d.name!, phone: d.phone!, topic: d.topic, message: d.message,
      email: d.email, address: d.city ? `${d.address}, ${d.city}` : d.address, pincode: d.pincode, product: d.product, phoneVerified: await isPhoneProven(d.phone!, data.get("otpProof")?.toString()),
    });
    if (kind === "sampleKit") after(() => trackStep("sample_kit", false));
    const link = await adminLink("/admin/enquiries");
    after(() => tellTeam(kind, leadMail(lead, link)));
    if (kind === "sampleKit") after(() => mailKitRequested(lead));
    return { status: "ok", ref: lead.ref };
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "submitLead failed", { kind, err: String(err) });
    const text = await visitorMessage(err, "leadFailed");
    return { status: "error", errors: { form: [text], phone: [text] } };
  }
}

export async function submitLead(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!bridged()) {
    if (await shopClosedHere()) {
      await sendAdminToLogin();
      return { status: "error", errors: { form: [await message("somethingWrong")] } };
    }
    return submitLeadHere(kind, data);
  }
  // the live website: the form goes to v1 as plain fields
  const fields = Object.fromEntries([...data.entries()].filter((e): e is [string, string] => typeof e[1] === "string"));
  try {
    return await viaV1<LeadState>("submitLead", [kind, fields]);
  } catch (err) {
    log("error", "bridge unavailable", { action: "submitLead", err: String(err) });
    return { status: "error", errors: { form: [await message("somethingWrong")] } };
  }
}
