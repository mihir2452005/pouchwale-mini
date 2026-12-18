"use server";

import { z } from "zod";
import { CALLBACK_TOPICS } from "@/lib/forms";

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
 * Server Function behind the enquiry forms.
 * STAGING: validated on the server, then not stored or sent anywhere yet.
 * Before launch it should hand the request to the team's inbox or CRM and be rate limited.
 */
export async function submitLead(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!Object.hasOwn(SCHEMAS, kind)) return { status: "error", errors: { form: ["Unknown form"] } };
  const schema: z.ZodType = SCHEMAS[kind]; // the forms differ, the handling does not
  const parsed = schema.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { status: "error", errors: z.flattenError(parsed.error).fieldErrors };
  return { status: "ok", ref: `PWM-${kind === "sampleKit" ? "KIT" : "CB"}-${Math.floor(10000 + Math.random() * 90000)}` };
}
