import "server-only";
import { z } from "zod";
import type { Result } from "@/app/admin/actions";
import { act } from "./act";
import { badRequest } from "./errors";
import { OwnCreditInput, OwnInput, approveOwn, correctOwn, makeCredit, sendToCustomer } from "./invoices";

const Details = z.discriminatedUnion("do", [
  OwnInput.extend({ do: z.literal("approve") }), OwnInput.extend({ do: z.literal("correct") }), OwnCreditInput.extend({ do: z.literal("credit") }),
]);

/** Saves an uploaded invoice or credit note, then emails it. `read` gives the PDF, and is only called once the admin may upload one. */
export async function saveOwn(id: string, details: string, read: () => Promise<Buffer>): Promise<Result<{ id: string; message: string }>> {
  return act("invoices.approve", async admin => {
    let typed: unknown;
    try { typed = JSON.parse(details); } catch { throw badRequest("Reload the page and try again."); }
    const d = Details.parse(typed), key = z.uuid().parse(id), pdf = await read();
    const made = d.do === "approve" ? await approveOwn(key, d, pdf, admin) : d.do === "correct" ? await correctOwn(key, d, pdf, admin) : await makeCredit(key, d, admin, { number: d.number, date: d.date, pdf });
    const mail = await sendToCustomer(made.id, admin.id, d.do === "correct");
    return { id: made.id, message: mail.ok ? `${made.number} is saved and sent to the customer.` : `${made.number} is saved, but the email did not go out. ${mail.message}` };
  });
}
