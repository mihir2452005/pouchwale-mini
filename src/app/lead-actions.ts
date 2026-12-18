"use server";

import { z } from "zod";
import { after } from "next/server";
import { CALLBACK_TOPICS } from "@/lib/forms";
import { createLead, trackStep } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { AppError, log } from "@/server/errors";
import { isPhoneVerified } from "@/server/otp";
import { hasDatabase } from "@/server/db";

// accepts "+91 98765 43210", "098765-43210" or "9876543210"
const phone = z.string()
  .transform(s => s.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, { error: "Enter a 10-digit Indian mobile number" }));

const SCHEMAS = {
  callback: z.object({
    name: z.string().trim().min(2, { error: "Tell us your name" }).max(120),
    phone,
    topic: z.enum(CALLBACK_TOPICS, { error: "Pick what it’s about" }),
    message: z.string().trim().max(2000).optional(),
  }),
  // free sample kit: where to post it
  sampleKit: z.object({
    name: z.string().trim().min(2, { error: "Tell us your name" }).max(120),
    phone,
    email: z.email({ error: "Enter your email address" }),
    address: z.string().trim().min(10, { error: "Add your full address" }).max(400),
    city: z.string().trim().min(2, { error: "Add your city" }).max(80),
    pincode: z.string().trim().regex(/^\d{6}$/, { error: "Enter a 6-digit pincode" }),
    product: z.string().trim().max(200).optional(),
    phoneVerified: z.literal("1", { error: "Verify your mobile number with the OTP" }),
  }),
};

export type LeadKind = keyof typeof SCHEMAS;
export type LeadState =
  | { status: "idle" }
  | { status: "ok"; ref: string }
  | { status: "error"; errors: Record<string, string[] | undefined> };

/**
 * Server Function behind the enquiry forms (the free sample kit, and the call-back form if it is used again):
 * validated, rate limited, then saved as an enquiry (Admin → Enquiries) and linked to the customer with that mobile.
 * Problems are reported on the mobile-number field, because the form shows its messages under each field.
 */
export async function submitLead(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!Object.hasOwn(SCHEMAS, kind)) return { status: "error", errors: { form: ["Unknown form"] } };
  const schema: z.ZodType = SCHEMAS[kind]; // the forms differ, the handling does not
  const parsed = schema.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { status: "error", errors: z.flattenError(parsed.error).fieldErrors };
  const d = parsed.data as Record<string, string | undefined>;
  // the live site (no database yet): checked, then answered with a reference as before; nothing is stored
  if (!hasDatabase()) return { status: "ok", ref: `PWM-${kind === "sampleKit" ? "KIT" : "CB"}-${Math.floor(10000 + Math.random() * 90000)}` };
  try {
    // the sample kit needs a verified mobile: a signed proof from the OTP check (once OTP is switched on in the admin)
    if (kind === "sampleKit" && !(await isPhoneVerified(d.phone!, data.get("otpProof")?.toString()))) {
      return { status: "error", errors: { phone: ["Verify your mobile number with the OTP again."] } };
    }
    const { ip } = await clientInfo();
    await rateLimit(`lead:${ip}`, 5, 600);
    const lead = await createLead({
      kind, name: d.name!, phone: d.phone!, topic: d.topic, message: d.message,
      email: d.email, address: d.city ? `${d.address}, ${d.city}` : d.address, pincode: d.pincode, product: d.product, phoneVerified: d.phoneVerified === "1",
    });
    if (kind === "sampleKit") after(() => trackStep("sample_kit", false));
    return { status: "ok", ref: lead.ref };
  } catch (err) {
    const message = err instanceof AppError ? err.message : "We couldn’t send that just now. Please try again in a minute.";
    if (!(err instanceof AppError)) log("error", "submitLead failed", { kind, err: String(err) });
    return { status: "error", errors: { form: [message], phone: [message] } };
  }
}
