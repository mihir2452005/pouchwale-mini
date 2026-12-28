"use server";

import { z } from "zod";
import type { ChatAnswer } from "@/lib/chat";
import { CustomerSend, customerSays } from "@/server/chat";
import { AppError, log } from "@/server/errors";
import { message, visitorMessage } from "@/server/messages";
import { shopAction } from "@/server/v1-client";

/** The customer's side of the chat with the designer (Your orders). Reading goes through POST /api/v1/chat. */

async function sendChatHere(input: unknown): Promise<ChatAnswer> {
  try {
    return { ok: true, chat: await customerSays(CustomerSend.parse(input)) };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "sendChat failed", { err: String(err) });
    return { ok: false, error: await visitorMessage(err, "chatFailed") };
  }
}

export async function sendChat(input: unknown): Promise<ChatAnswer> {
  return shopAction("sendChat", [input], sendChatHere, async () => ({ ok: false as const, error: await message("chatFailed") }));
}
