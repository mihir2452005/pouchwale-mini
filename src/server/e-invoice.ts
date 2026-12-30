import "server-only";
import { rupees, type InvoiceKind } from "@/lib/invoice";
import { badRequest } from "./errors";

/**
 * Reads what the accountant brings from the government e-invoice portal (or accounting software): the downloaded JSON
 * file, or the text inside the QR code. The QR text is a signed token that names the document it belongs to, so a code
 * of another invoice is refused. The signature itself is not checked here; the GST app does that when the QR is scanned.
 */
export type EInvoice = { irn: string; ack: string | null; ackAt: string | null; qr: string };
type Doc = { kind: InvoiceKind; number: string; /** dd/mm/yyyy */ date: string; seller: string; buyer: string; total: number };

const TOKEN = /^[\w-]+\.[\w-]+\.[\w-]+$/;

/** Every record in the file that has a signed QR code, however deep it stands and however the names are written. */
function records(x: unknown, found: Record<string, unknown>[] = []) {
  if (Array.isArray(x)) x.forEach(y => records(y, found));
  else if (x && typeof x === "object") {
    const o = Object.fromEntries(Object.entries(x).map(([k, v]) => [k.toLowerCase(), v]));
    if (typeof o.signedqrcode === "string") found.push(o);
    else Object.values(o).forEach(y => records(y, found));
  }
  return found;
}

function inside(token: string): Record<string, unknown> | null {
  if (!TOKEN.test(token)) return null;
  try {
    const { data } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { data?: unknown };
    const d = typeof data === "string" ? JSON.parse(data) : data;
    return d && typeof d === "object" ? d as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export function readEInvoice(raw: string, doc: Doc): EInvoice {
  const text = raw.replace(/^\ufeff/, "").trim();
  let list: Record<string, unknown>[];
  if (/^[[{]/.test(text)) {
    try { list = records(JSON.parse(text)); } catch { throw badRequest("This file can’t be read. Download the JSON file again."); }
    if (!list.length) throw badRequest("There is no signed QR code in this file. Use the JSON file you download after the IRN is made, not the one you upload to make it.");
  } else list = [{ signedqrcode: text.replace(/\s+/g, "") }];

  const same = (a: unknown, b: string) => String(a ?? "").trim().toUpperCase() === b.toUpperCase();
  const read = list.map(o => ({ o, d: inside(String(o.signedqrcode).trim()) })).filter(x => x.d);
  if (!read.length) throw badRequest("This is not the text of an e-invoice QR code. Copy all of it, or choose the JSON file.");
  // a file can hold many invoices: ours is found by its number
  const hit = read.find(x => same(x.d!.DocNo, doc.number));
  if (!hit) throw badRequest(read.length === 1 ? `This e-invoice is for ${String(read[0].d!.DocNo).slice(0, 40)}, not for ${doc.number}.` : `${doc.number} is not in this file.`);
  const d = hit.d!;
  const wrong = [
    !same(d.DocTyp, doc.kind === "invoice" ? "INV" : "CRN") && `the document type is not ${doc.kind === "invoice" ? "invoice" : "credit note"}`,
    !same(d.SellerGstin, doc.seller) && "our GSTIN is different",
    !same(d.BuyerGstin, doc.buyer) && "the customer’s GSTIN is different",
    !same(d.DocDt, doc.date) && `the date is ${String(d.DocDt).slice(0, 20)}, not ${doc.date}`,
    !(Math.abs(Number(d.TotInvVal) * 100 - doc.total) <= 100) && `the total is ${rupees(Math.round(Number(d.TotInvVal) * 100) || 0)}, not ${rupees(doc.total)}`,
  ].filter(Boolean);
  if (wrong.length) throw badRequest(`This e-invoice does not match ${doc.number}: ${wrong.join(", ")}.`);
  const irn = String(d.Irn ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(irn)) throw badRequest("There is no valid IRN in this QR code.");
  const short = (x: unknown) => (x === undefined || x === null || x === "" ? null : String(x).slice(0, 40));
  return { irn, ack: short(hit.o.ackno), ackAt: short(hit.o.ackdt ?? d.IrnDt), qr: String(hit.o.signedqrcode).trim() };
}

