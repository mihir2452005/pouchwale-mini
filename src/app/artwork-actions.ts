"use server";

import { CODE_SHAPE } from "@/lib/order-code";
import { z } from "zod";
import { shopAction } from "@/server/v1-client";
import { revalidatePath } from "next/cache";
import { clientInfo } from "@/server/auth";
import { AppError, log } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { limit } from "@/server/limits";
import { message, visitorMessage } from "@/server/messages";
import { artworkStateFor, artworkToAttach, finishUpload, mb, startUpload } from "@/server/artwork";
import { isApproveWord } from "@/lib/approve-word";
import { ATTACH_MAX_BYTES } from "@/server/integrations";
import { adminLink, tellTeam, wordedMail } from "@/server/team-mail";
import { tellCustomer } from "@/server/customer-mail";
import { afterInTurn } from "@/server/in-turn";
import { approveProof, askProofChange, proofPage, tellDesigner, tellDesignerApproved, tellNewPo } from "@/server/production";
import { tellApproved } from "@/server/team-steps";

/**
 * Server Functions behind the artwork box (thank-you screen and Your orders). The pieces of each file go to
 * PUT /api/v1/artwork/[fileId]/[part]; these only start and finish a submission and read its state.
 * `pass` is the upload pass the browser got with its order; a signed-in customer needs none.
 */

const Code = z.string().regex(CODE_SHAPE);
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
    await rateLimit(`artwork-start:${ip}`, limit("ARTWORK_PER_VISITOR"), 3600);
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
    const link = await adminLink(`/admin/orders/${done.order.code}`);
    afterInTurn(() => tellTeamArtwork(done, link));
    // the customer's update, once every design has its artwork (Admin → Customer emails and Customer updates)
    if (done.complete) afterInTurn(() => tellCustomer("artworkReceived", done.order.id));
    revalidatePath("/account");
    return { ok: true as const, state: await artworkStateFor(v.code, v.pass) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "finishArtworkUpload failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "artworkFailed") };
  }
}

/**
 * Emails the team or the designers (Admin → Team emails) once every design of the order has artwork, with the
 * files attached: all of them the first time, only the new ones when a design is replaced. Files too big for an email
 * are listed with the admin link instead. Never fails the upload.
 */
async function tellTeamArtwork(done: Awaited<ReturnType<typeof finishUpload>>, link: string | null) {
  if (!done.complete) return; // more designs to come: one email when they're all in
  const { order: o, replaced, submission, slot, designs } = done;
  const which = designs > 1 ? `variant ${slot} of ${designs}` : "the artwork";
  await tellTeam("artwork", async () => {
    let files: Awaited<ReturnType<typeof artworkToAttach>>;
    try {
      files = await artworkToAttach(o, replaced ? submission : null, ATTACH_MAX_BYTES);
    } catch (err) {
      log("warn", "artwork could not be read for the email, sending it without the files", { order: o.code, err: String(err) });
      files = done.files.map(f => ({ name: f.name, size: f.size, slot, content: null }));
    }
    const attachments = files.flatMap(f => (f.content ? [{ filename: f.name, content: f.content }] : []));
    const worded = (attached: boolean) => wordedMail("artwork", o, link, {
      update: replaced ? "New artwork version" : "Artwork received",
      artwork: replaced ? `a new version of ${which}` : designs > 1 ? `the last of ${designs} variants (${which})` : "the artwork",
      files: files.map(f => `- ${f.name} (${mb(f.size)})${f.unsafe ? ": not attached, it couldn't be checked or has a warning. Open the order" : attached && f.content ? "" : ": not attached, download it from the order"}`).join("\n"),
    });
    return { mail: { ...(await worded(true)), attachments }, plain: await worded(false) };
  }, o.id);
}

/* ---------- our design, for the customer to approve ---------- */

const Proof = z.object({ code: Code, pass: Pass, slot: z.number().int().min(1).max(500), version: z.number().int().min(1) });

async function getProofPageHere(input: unknown) {
  try {
    const v = Proof.omit({ version: true }).extend({ page: z.number().int().min(0).max(20) }).parse(input);
    return { ok: true as const, ...(await proofPage(v.code, v.pass, v.slot, v.page)) };
  } catch (err) {
    return { ok: false as const, error: await visitorMessage(err, "proofFailed") };
  }
}

async function approveDesignHere(input: unknown) {
  try {
    const v = Proof.extend({ word: z.string().max(100).refine(isApproveWord) }).parse(input);
    const done = await approveProof(v.code, v.pass, v.slot, v.version);
    const link = await adminLink(`/admin/purchase-orders/${done.order.code}`);
    afterInTurn(() => tellNewPo(done.jobId, link));
    afterInTurn(() => tellDesignerApproved(done.jobId));
    afterInTurn(() => tellApproved(done));
    if (done.all) afterInTurn(() => tellCustomer("artworkApproved", done.order.id, { note: "" }));
    revalidatePath("/account");
    return { ok: true as const, state: await artworkStateFor(v.code, v.pass) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "approveDesign failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "proofSaveFailed") };
  }
}

async function askDesignChangeHere(input: unknown) {
  try {
    const v = Proof.extend({ note: z.string().trim().min(3).max(1000) }).parse(input);
    const { order } = await askProofChange(v.code, v.pass, v.slot, v.version, v.note);
    const link = await adminLink(`/admin/artwork/${order.code}`);
    afterInTurn(() => tellDesigner(order, [v.slot], v.note, link, true));
    revalidatePath("/account");
    return { ok: true as const, state: await artworkStateFor(v.code, v.pass) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "askDesignChange failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "proofSaveFailed") };
  }
}

export async function getProofPage(input: unknown) {
  return shopAction("getProofPage", [input], getProofPageHere, async () => ({ ok: false as const, error: await message("proofFailed") }));
}

export async function approveDesign(input: unknown) {
  return shopAction("approveDesign", [input], approveDesignHere, async () => ({ ok: false as const, error: await message("proofSaveFailed") }));
}

export async function askDesignChange(input: unknown) {
  return shopAction("askDesignChange", [input], askDesignChangeHere, async () => ({ ok: false as const, error: await message("proofSaveFailed") }));
}

export async function getArtworkState(code: unknown, pass: unknown) {
  return shopAction("getArtworkState", [code, pass], getArtworkStateHere, async () => ({ ok: false as const, error: await message("artworkLoadFailed") }));
}

export async function startArtworkUpload(input: unknown) {
  return shopAction("startArtworkUpload", [input], startArtworkUploadHere, async () => ({ ok: false as const, error: await message("artworkFailed") }));
}

export async function finishArtworkUpload(input: unknown) {
  return shopAction("finishArtworkUpload", [input], finishArtworkUploadHere, async () => ({ ok: false as const, error: await message("artworkFailed") }));
}
