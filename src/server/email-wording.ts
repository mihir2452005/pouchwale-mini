import "server-only";
import { createHash } from "node:crypto";
import type { Content } from "@/content/registry";
import { defaultContent } from "@/content/registry";
import { fillTokens } from "@/content/text";
import { CUSTOMER_EMAILS, type CustomerEmail, type EmailKey } from "@/lib/customer-emails";
import { MAX_LINE } from "@/lib/email-picture";

/**
 * Customer emails saved in Admin before they got moving pictures and boxes. What the admin wrote is kept, ours is
 * replaced by the new wording. Once they are saved again on the new screen, this is not used any more.
 */

/** The texts we wrote before (SHA-256, first 10): saved unchanged, they are not the admin's own. */
const OURS = new Set(["db634c4691", "ea267cda6e", "08e1770dab", "d81dbc72d9", "a011358061", "602fce3be6", "6588246abb", "b2cd47daad", "042c17a06b", "05629ff172", "f03cebb48e", "89dc574e42", "41a1780528", "7a54422839", "7c5c65539d", "fbfec56c81", "4daac9a099", "23f8769d5e", "7f2cb30a4b", "eecd476d02", "98b3149acc", "71f97f4f3b", "0c966c1b18"]);

/** No email asks for a reply any more: the sentences that did are left out, with the question before them ("Questions? Just reply ..."). */
const noReply = (text: string) => text.replace(/(?:[^.!?\n]*\?[ \t]*)?[^.!?\n]*\breply to (?:this|the) email\b[^.!?\n]*[.!?]?/gi, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

type Older = Partial<Omit<CustomerEmail, "picture">> & { headline?: string };

export function upgradeWording(k: EmailKey, { headline = "", text = "", ...rest }: Older): Partial<CustomerEmail> {
  const ours = CUSTOMER_EMAILS[k].wording, p = ours.picture;
  const same = `${p.line1} ${p.line2}`.toLowerCase() === headline.trim().toLowerCase() || /\{\w+\}/.test(headline) || !headline.trim();
  const words = headline.trim().split(/\s+/);
  // the headline in two lines of about the same length
  const at = words.findIndex((_, i) => words.slice(0, i + 1).join(" ").length >= headline.trim().length / 2) + 1;
  const picture = same ? p : { ...p, line1: words.slice(0, at).join(" ").slice(0, MAX_LINE), line2: words.slice(at).join(" ").slice(0, MAX_LINE) };
  const own = text.trim() && !OURS.has(createHash("sha256").update(text.trim()).digest("hex").slice(0, 10)) ? noReply(text) : "";
  return { ...rest, picture, text: own || ours.text };
}

/** The order confirmation and the sample kit answer, when they were changed in Website content. */
export function olderWording(k: "orderConfirmed" | "kitRequested", saved: { subject: string; body: string }, content: Content): Partial<CustomerEmail> {
  const first = defaultContent()[k === "orderConfirmed" ? "orderEmail" : "kitEmail"], ours = CUSTOMER_EMAILS[k];
  // the details stay details, anything else that Website content fills in is filled in now
  const fill = (s: string) => fillTokens(s, content, Object.fromEntries(Object.keys(ours.details).map(d => [d, `{${d}}`])));
  return {
    ...(saved.subject !== first.subject && { subject: fill(saved.subject) }),
    ...(saved.body !== first.body && { text: noReply(fill(saved.body)) || ours.wording.text }),
  };
}
