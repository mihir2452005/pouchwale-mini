"use server";

import { after } from "next/server";
import { z } from "zod";
import type { Result } from "./actions";
import { act } from "@/server/act";
import {
  CreditFields, DraftInput, InvoiceSetupInput, approve, businessOf, getInvoiceSetup, makeCredit, makeDraft, redoDraft, registerSaved, saveDraft, saveEwayBill, saveInvoiceSetup, saveIrn, sendBack, sendToCustomer, tellAccountant, tellSentBack,
} from "@/server/invoices";
import { PortalInput, savePortal } from "@/server/gst-portal";
import { badRequest } from "@/server/errors";
import type { Party } from "@/lib/invoice";

/** Admin → Invoices. The server checks the permission in every action; the screens only hide what can't be used. */

const Id = z.uuid();
const Version = z.number().int();

export async function saveInvoiceDraft(id: string, data: unknown): Promise<Result> {
  return act("invoices.approve", async admin => { await saveDraft(Id.parse(id), DraftInput.parse(data), admin); return {}; });
}

/** Approves, then emails the customer and says how that went. */
export async function approveInvoice(id: string, version: unknown): Promise<Result<{ message: string; sent: boolean }>> {
  return act("invoices.approve", async admin => {
    const done = await approve(Id.parse(id), Version.parse(version), admin);
    const mail = await sendToCustomer(done.id, admin.id);
    return { sent: mail.ok, message: mail.ok ? `Invoice ${done.number} is approved${mail.registered ? ", registered with the government" : ""} and sent to the customer.` : mail.waits ? `Invoice ${done.number} is approved. ${mail.message}` : `Invoice ${done.number} is approved, but the email did not go out. ${mail.message}` };
  });
}

export async function sendInvoiceBack(id: string, version: unknown, note: unknown): Promise<Result> {
  return act("invoices.approve", async admin => {
    const text = z.string().trim().min(3, "Write what the team should correct.").max(500).parse(note);
    await sendBack(Id.parse(id), Version.parse(version), text, admin);
    after(() => tellSentBack(id, admin.name || admin.email));
    return {};
  });
}

/** Reads the order again: the accountant after a change, or the team after correcting an order that was sent back. */
export async function redoInvoice(id: string): Promise<Result<{ message: string }>> {
  return act(["invoices.approve", "orders.update"], async admin => {
    const { back } = await redoDraft(Id.parse(id), admin);
    if (back) after(() => tellAccountant(id, true));
    return { message: back ? "Sent to the accountant again." : "The draft is made again from the order." };
  });
}

export async function makeInvoice(orderId: string): Promise<Result<{ id: string }>> {
  return act(["invoices.approve", "orders.update"], async admin => {
    const id = await makeDraft(Id.parse(orderId), admin);
    after(() => tellAccountant(id));
    return { id };
  });
}

export async function emailInvoice(id: string): Promise<Result<{ message: string }>> {
  return act("invoices.approve", async admin => {
    const r = await sendToCustomer(Id.parse(id), admin.id, true);
    return { message: r.ok ? r.message : `Not sent. ${r.message}` };
  });
}

/** Registers an approved document with the government again, then emails the customer. */
export async function registerInvoice(id: string): Promise<Result<{ message: string }>> {
  return act("invoices.approve", async admin => {
    const r = await registerSaved(Id.parse(id), admin);
    if (!r.ok) return { message: `Not registered. ${r.message}` };
    const mail = await sendToCustomer(id, admin.id);
    return { message: mail.ok ? `${r.message} It is sent to the customer.` : `${r.message} The email did not go out. ${mail.message}` };
  });
}

/** The name and address of a business in the GST records, for "Bill to". */
export async function findBusiness(gstin: unknown): Promise<Result<{ party: Party; message: string }>> {
  return act("invoices.approve", async () => {
    const { party, status } = await businessOf(z.string().trim().toUpperCase().max(20).parse(gstin));
    return { party, message: /^active$/i.test(status) ? "Filled in from the GST records. Check it, then save." : `Filled in, but the GST records say this GSTIN is “${status || "unknown"}”. Ask the customer.` };
  });
}

/** The JSON file from the e-invoice portal, or the text of its QR code. Saved only when it belongs to this invoice; then the customer gets it. */
export async function addIrn(id: string, version: unknown, text: unknown): Promise<Result<{ message: string }>> {
  return act("invoices.approve", async admin => {
    const raw = z.string().trim().min(1, "Choose the JSON file, or paste the text of the QR code.").max(800_000, "This file is too big. Download the JSON of this invoice only.").parse(text);
    const { number } = await saveIrn(Id.parse(id), Version.parse(version), raw, admin);
    const mail = await sendToCustomer(id, admin.id);
    return { message: mail.ok ? `Saved. ${number} is sent to the customer.` : `Saved, but the email did not go out. ${mail.message}` };
  });
}

export async function setEwayBill(id: string, version: unknown, no: unknown): Promise<Result> {
  return act("invoices.approve", async admin => {
    const ewayBill = z.string().transform(s => s.replace(/\s+/g, "")).refine(s => /^(\d{12})?$/.test(s), "An e-way bill number has 12 digits.").parse(no);
    await saveEwayBill(Id.parse(id), Version.parse(version), ewayBill, admin);
    return {};
  });
}

export async function creditInvoice(id: string, data: unknown): Promise<Result<{ id: string; message: string }>> {
  return act("invoices.approve", async admin => {
    const made = await makeCredit(Id.parse(id), CreditFields.parse(data), admin);
    const mail = await sendToCustomer(made.id, admin.id);
    return { id: made.id, message: mail.ok ? `Credit note ${made.number} is made and sent to the customer.` : mail.waits ? `Credit note ${made.number} is made. ${mail.message}` : `Credit note ${made.number} is made, but the email did not go out. ${mail.message}` };
  });
}

export async function saveInvoicing(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("invoices.setup", admin => saveInvoiceSetup(InvoiceSetupInput.parse(data), was, admin));
}

/** The login for registering invoices with the government. Switched on only when it works. */
export async function saveGstPortal(data: unknown, was: unknown): Promise<Result<{ message: string; note?: string }>> {
  return act("invoices.setup", async admin => {
    const input = PortalInput.parse(data), setup = await getInvoiceSetup();
    if (input.on && (!setup.gstin || !setup.city || !setup.pincode)) throw badRequest("Save the company GSTIN, city and pincode above first.");
    const { on, ...kept } = await savePortal(input, was, setup.gstin, admin);
    return { ...kept, message: on ? "The login works. Invoices are now registered automatically." : "Saved. Automatic registration is off." };
  });
}
