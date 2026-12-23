import "server-only";
import { AppError, TooManyError } from "./errors";
import { getContent, getPricing, rulesOf } from "./site";
import { fillTokens } from "@/content/text";
import type { Content } from "@/content/registry";

/**
 * Messages the shop's server sends back to visitors, in the words set in Admin → Website content → Error messages.
 * Server code throws or returns a message key; the wording is looked up here, so every one of them is editable.
 */
export type MessageKey = keyof Content["messages"];

/** A visitor-facing error with editable wording (Admin → Website content → Error messages). */
export class ShopError extends AppError {
  constructor(public key: MessageKey, public vars: Record<string, string | number> = {}, status = 400) {
    super(status, key, key);
  }
}

/** The wording of one message, with its {values} filled in. */
export async function message(key: MessageKey, vars: Record<string, string | number> = {}) {
  const [c, pricing] = await Promise.all([getContent(), getPricing()]);
  return fillTokens(c.messages[key], c, vars, rulesOf(pricing));
}

/**
 * What to tell the visitor about an error. Only messages written for visitors pass through: anything else (for
 * example a problem with the admin's saved keys) becomes the fallback, so internal wording never reaches the shop.
 */
export async function visitorMessage(err: unknown, fallback: MessageKey) {
  if (err instanceof ShopError) return message(err.key, err.vars);
  if (err instanceof TooManyError) return message("tooMany", { wait: err.wait });
  return message(fallback);
}

/** The message for the first problem in a form, by the field it is about. */
export async function fieldMessage(path: PropertyKey | undefined, byField: Record<string, MessageKey>, fallback: MessageKey = "checkDetails") {
  return message((typeof path === "string" && byField[path]) || fallback);
}
