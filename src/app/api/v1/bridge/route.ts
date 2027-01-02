import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { openRequest, runBridged } from "@/server/bridge";
import { errorPayload, route } from "@/server/http";
import { notFound } from "@/server/errors";
import { accountView } from "@/server/customer";
import type { BridgeAction } from "@/server/v1-client";
import { confirmPayment, placeOrder, trackOrder } from "@/app/actions";
import { requestOtp, verifyOtp } from "@/app/otp-actions";
import { changeDeliveryAddress, confirmExtraPayment, customerLogin, customerLogout, downloadInvoice, savedDetails, startExtraPayment } from "@/app/account-actions";
import { approveDesign, askDesignChange, finishArtworkUpload, getArtworkState, getProofPage, startArtworkUpload } from "@/app/artwork-actions";
import { confirmKitPayment, submitLead, type LeadKind } from "@/app/lead-actions";
import { lookupPincode } from "@/app/pincode-actions";
import { reportPayTrouble } from "@/app/payment-actions";
import { sendChat } from "@/app/chat-actions";
import { CustomerLook, customerChat } from "@/server/chat";
import { fullToday } from "@/server/capacity";

/**
 * POST /api/v1/bridge — for the live website only (see src/server/bridge.ts). It has no database, so it sends its
 * visitors' shop actions here, sealed with BRIDGE_SECRET (AES-256-GCM, a key per message, one use only). Not part
 * of the public API: anything that isn't a fresh, intact, sealed message gets 404.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
const ACTIONS: Record<BridgeAction, (...args: any[]) => Promise<unknown>> = {
  placeOrder, confirmPayment, trackOrder,
  requestOtp, verifyOtp,
  customerLogin, customerLogout, savedDetails, startExtraPayment, confirmExtraPayment, changeDeliveryAddress, accountView, downloadInvoice,
  getArtworkState, startArtworkUpload, finishArtworkUpload, getProofPage, approveDesign, askDesignChange,
  lookupPincode, confirmKitPayment, reportPayTrouble, sendChat, fullToday,
  customerChat: (look: unknown) => customerChat(CustomerLook.parse(look)),
  // the form arrives as plain fields; the action reads FormData
  submitLead: (kind: LeadKind, fields: unknown) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(z.record(z.string(), z.string().max(5000)).parse(fields))) form.set(k, v);
    return submitLead(kind, form);
  },
};

const PATH = "/api/v1/bridge";
const MAX_BYTES = 1_000_000;
const Call = z.object({ action: z.string(), args: z.array(z.unknown()).max(4) });

export const POST = route(async req => {
  await connection();
  const msg = await openRequest(req, PATH, MAX_BYTES);
  if (!msg) throw notFound();
  const call = Call.safeParse(msg.meta.call);
  if (!call.success || !Object.hasOwn(ACTIONS, call.data.action)) {
    return msg.reply(400, { error: { code: "bad_request", message: "Unknown action." } });
  }
  const { action, args } = call.data;
  return runBridged(msg.visitor, async ctx => {
    try {
      const result = await ACTIONS[action as BridgeAction](...args);
      return msg.reply(200, { result, customer: ctx.setCustomer });
    } catch (err) {
      const { status, body } = errorPayload(err, randomUUID(), PATH);
      return msg.reply(status, body);
    }
  });
});
