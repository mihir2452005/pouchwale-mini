"use server";

import { z } from "zod";
import { getContent } from "@/server/site";
import { createLead } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { AppError, log } from "@/server/errors";

// accepts "+91 98765 43210", "098765-43210" or "9876543210"
const phone = z.string()
  .transform(s => s.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, { error: "Enter a 10-digit Indian mobile number" }));

const KINDS = ["callback"] as const;
export type LeadKind = (typeof KINDS)[number];
export type LeadState =
  | { status: "idle" }
  | { status: "ok"; ref: string }
  | { status: "error"; errors: Record<string, string[] | undefined> };

/**
 * Server Function behind the enquiry forms: validated, rate limited, then saved as an enquiry (Admin → Enquiries)
 * and linked to the customer with that mobile number. The topic choices come from Admin → Website content.
 */
export async function submitLead(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!KINDS.includes(kind)) return { status: "error", errors: { form: ["Unknown form"] } };
  const topics = (await getContent()).contact.topics;
  const schema = z.object({
    name: z.string().trim().min(2, { error: "Tell us your name" }).max(120),
    phone,
    topic: z.string().refine(t => topics.includes(t), { error: "Pick what it’s about" }),
    message: z.string().trim().max(2000).optional(),
  });
  const parsed = schema.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { status: "error", errors: z.flattenError(parsed.error).fieldErrors };
  try {
    const { ip } = await clientInfo();
    await rateLimit(`lead:${ip}`, 5, 600);
    const lead = await createLead({ kind, ...parsed.data });
    return { status: "ok", ref: lead.ref };
  } catch (err) {
    if (err instanceof AppError) return { status: "error", errors: { form: [err.message] } };
    log("error", "submitLead failed", { err: String(err) });
    return { status: "error", errors: { form: ["We couldn't send that just now. Please call us instead."] } };
  }
}
