"use server";

import { z } from "zod";
import { bridged } from "@/server/bridge";
import { fromV1 } from "@/server/v1-client";
import { after } from "next/server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { clientInfo } from "@/server/auth";
import { AppError, log } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { message, visitorMessage } from "@/server/messages";
import { artworkStateFor, finishUpload, mb, startUpload } from "@/server/artwork";
import { getEmailConfig, sendEmail } from "@/server/integrations";

/**
 * Server Functions behind the artwork box (thank-you screen and Your orders). The pieces of each file go to
 * PUT /api/v1/artwork/[fileId]/[part]; these only start and finish a submission and read its state.
 * `pass` is the upload pass the browser got with its order; a signed-in customer needs none.
 */

const Code = z.string().regex(/^PWM-[A-Z0-9-]{3,40}$/i);
const Pass = z.string().max(2000).nullish();

async function getArtworkStateHere(code: unknown, pass: unknown) {
  try {
    return { ok: true as const, state: await artworkStateFor(Code.parse(code), Pass.parse(pass)) };
  } catch (err) {
    return { ok: false as const, error: await visitorMessage(err, "artworkNoAccess") };
  }
}

const StartSchema = z.object({
  code: Code, pass: Pass,
  // which design of the order these files are for (1 = the first)
  slot: z.number().int().min(1).max(500).default(1),
  files: z.array(z.object({ name: z.string().trim().min(1).max(300), size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), mime: z.string().max(200) })).min(1).max(2),
});

async function startArtworkUploadHere(input: unknown) {
  try {
    const v = StartSchema.parse(input);
    const { ip } = await clientInfo();
    await rateLimit(`artwork-start:${ip}`, 30, 3600);
    return { ok: true as const, ...(await startUpload(v.code, v.pass, v.files, v.slot)) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "startArtworkUpload failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "artworkFailed") };
  }
}

const FinishSchema = z.object({ code: Code, pass: Pass, fileIds: z.array(z.uuid()).min(1).max(2) });

async function finishArtworkUploadHere(input: unknown) {
  try {
    const v = FinishSchema.parse(input);
    const done = await finishUpload(v.code, v.pass, v.fileIds);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? "https";
    after(() => tellTeam(done, host ? `${proto}://${host}/admin/orders/${done.order.code}` : null));
    revalidatePath("/account");
    return { ok: true as const, state: await artworkStateFor(v.code, v.pass) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "finishArtworkUpload failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "artworkFailed") };
  }
}

/** Emails the team (Admin → Payments, OTP & email) once every design of the order has artwork. Never fails the upload. */
async function tellTeam(done: Awaited<ReturnType<typeof finishUpload>>, link: string | null) {
  try {
    if (!done.complete) return; // more designs to come: one email when they're all in
    const cfg = await getEmailConfig();
    if (!cfg) return;
    const { order: o, replaced, files, slot, designs } = done;
    const which = designs > 1 ? `variant ${slot} of ${designs}` : "the artwork";
    const r = await sendEmail(cfg, {
      subject: `${replaced ? "New artwork version" : "Artwork received"}: ${o.code} (${o.contactName})`,
      text: [
        `${o.contactName} (${o.mobile}) sent ${replaced ? `a new version of ${which}` : designs > 1 ? `the last of ${designs} variants (${which})` : "the artwork"} for order ${o.code}:`,
        "",
        ...files.map(f => `- ${f.name} (${mb(f.size)})`),
        "",
        link ? `Check it and approve it here: ${link}` : "Check it in the admin panel under Orders.",
      ].join("\n"),
    });
    if (!r.ok) log("warn", "artwork email not sent", { order: o.code, httpStatus: r.httpStatus, message: r.message });
  } catch (err) {
    log("warn", "artwork email failed", { err: String(err) });
  }
}

export async function getArtworkState(code: unknown, pass: unknown) {
  return bridged() ? fromV1("getArtworkState", [code, pass], getArtworkStateHere, async () => ({ ok: false as const, error: await message("artworkFailed") })) : getArtworkStateHere(code, pass);
}

export async function startArtworkUpload(input: unknown) {
  return bridged() ? fromV1("startArtworkUpload", [input], startArtworkUploadHere, async () => ({ ok: false as const, error: await message("artworkFailed") })) : startArtworkUploadHere(input);
}

export async function finishArtworkUpload(input: unknown) {
  return bridged() ? fromV1("finishArtworkUpload", [input], finishArtworkUploadHere, async () => ({ ok: false as const, error: await message("artworkFailed") })) : finishArtworkUploadHere(input);
}
