import { isValidGstin } from "./gstin";

/**
 * GST invoices and credit notes: the types, the tax arithmetic and the wording shared by the screens and the server.
 * All money is in paise. Within the company's own state the tax is CGST + SGST (half each); to any other state it is IGST.
 */

/** GST state codes (the first two digits of a GSTIN), as used for the place of supply. */
export const GST_STATES: readonly (readonly [code: string, name: string])[] = [
  ["35", "Andaman and Nicobar Islands"], ["37", "Andhra Pradesh"], ["12", "Arunachal Pradesh"], ["18", "Assam"], ["10", "Bihar"], ["04", "Chandigarh"],
  ["22", "Chhattisgarh"], ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["07", "Delhi"], ["30", "Goa"], ["24", "Gujarat"], ["06", "Haryana"],
  ["02", "Himachal Pradesh"], ["01", "Jammu and Kashmir"], ["20", "Jharkhand"], ["29", "Karnataka"], ["32", "Kerala"], ["38", "Ladakh"], ["31", "Lakshadweep"],
  ["23", "Madhya Pradesh"], ["27", "Maharashtra"], ["14", "Manipur"], ["17", "Meghalaya"], ["15", "Mizoram"], ["13", "Nagaland"], ["21", "Odisha"],
  ["34", "Puducherry"], ["03", "Punjab"], ["08", "Rajasthan"], ["11", "Sikkim"], ["33", "Tamil Nadu"], ["36", "Telangana"], ["16", "Tripura"],
  ["09", "Uttar Pradesh"], ["05", "Uttarakhand"], ["19", "West Bengal"], ["97", "Other Territory"],
];
export const stateName = (code: string) => GST_STATES.find(s => s[0] === code)?.[1] ?? "";
const plain = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/\b(and|the|islands?)\b/g, "").replace(/[^a-z]/g, "");
/** Older and misspelt names found in pincode lists. */
const ALIASES: Record<string, string> = { orissa: "21", pondicherry: "34", chattisgarh: "22", uttaranchal: "05", telengana: "36", tamilnadu: "33", dadranagarhaveli: "26", damandiu: "26" };
/** The code of a state written in words, or "" when it isn't one we know. */
export function stateCodeOf(name: string) {
  const key = plain(name);
  if (!key) return "";
  return GST_STATES.find(s => plain(s[1]) === key)?.[0] ?? ALIASES[key] ?? (key.includes("delhi") ? "07" : "");
}

export type InvoiceKind = "invoice" | "credit_note";
export type InvoiceStatus = "draft" | "sent_back" | "approved";
export const KIND_LABEL: Record<InvoiceKind, string> = { invoice: "Tax invoice", credit_note: "Credit note" };

export type Party = { name: string; address: string; city: string; pincode: string; /** GST state code */ state: string };
export type InvoiceLine = {
  kind: "pouch" | "extra" | "shipping";
  description: string; hsn: string; unit: string;
  /** GST in percent, as charged on the order */
  rate: number;
  qty: number;
  /** what the order says: `amount` (before GST) is for `baseQty` */
  baseQty: number; amount: number;
};
/** What the accountant can check and correct before approving. */
export type InvoiceDraft = {
  buyer: Party & { gstin: string }; ship: Party; /** state code: decides CGST + SGST or IGST */ placeOfSupply: string; lines: InvoiceLine[];
};
export type TaxLine = { description: string; hsn: string; unit: string; rate: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number };
export type Totals = { taxable: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number };

export type InvoiceSetup = {
  name: string; address: string; gstin: string;
  /** asked for separately by the government's e-invoice system; not printed (the address has them) */
  city: string; pincode: string;
  /** more lines under the address: CIN, phone, email */
  extra: string;
  hsn: string; unit: string;
  /** blank: the same as the pouches */
  shippingHsn: string;
  /** true: the shipping price has GST inside it, at the rate of the pouches */
  shippingTaxed: boolean;
  invoiceFormat: string; creditFormat: string;
  bank: string; terms: string; signatory: string;
};
export const DEFAULT_INVOICE_SETUP: InvoiceSetup = {
  name: "", address: "", gstin: "", city: "", pincode: "", extra: "", hsn: "", unit: "PCS", shippingHsn: "", shippingTaxed: true,
  invoiceFormat: "INV/{fy}/{number}", creditFormat: "CN/{fy}/{number}", bank: "", terms: "", signatory: "Authorised signatory",
};

/** The finished document: everything printed on it, kept as it was on the day it was approved. */
export type FinalInvoice = {
  seller: Pick<InvoiceSetup, "name" | "address" | "gstin" | "extra" | "bank" | "terms" | "signatory">;
  buyer: InvoiceDraft["buyer"]; ship: Party; placeOfSupply: string;
  lines: TaxLine[]; totals: Totals;
  order: { code: string; date: string };
  /** credit notes: the invoice it corrects, and why. `from` says which line of that invoice each line takes back. */
  corrects?: { number: string; date: string; reason: string; from: number[] };
};

/** 6 digits at least: above ₹5 crore of turnover GST does not take 4. */
export const isHsn = (s: string) => /^(\d{6}|\d{8})$/.test(s);
/** Approved, but not a valid invoice yet: above ₹5 crore of turnover, one for a customer with a GSTIN needs the government's number (IRN). An uploaded one (`own`) has it on its PDF. */
export const needsIrn = (x: { status: InvoiceStatus; final: Pick<FinalInvoice, "buyer"> | null; irn: string | null; own: boolean }) => x.status === "approved" && !x.own && !!x.final?.buyer.gstin && !x.irn;
/** Goods worth more than this (GST included) need an e-way bill to travel. In paise. */
export const EWAY_ABOVE = 50_000_00;
/** GST allows letters, digits, "-" and "/" and 16 characters at most. */
export const numberFrom = (format: string, fy: string, n: number) => format.replaceAll("{fy}", fy).replaceAll("{number}", String(n).padStart(4, "0"));
export function formatProblem(format: string): string | null {
  if (!format.includes("{number}")) return "The number format needs {number} in it.";
  if (!format.includes("{fy}")) return "The number format needs {fy} in it, because numbers start again every financial year.";
  const sample = numberFrom(format, "26-27", 99999);
  if (!/^[A-Za-z0-9/-]+$/.test(sample)) return "GST allows only letters, digits, - and / in an invoice number.";
  return sample.length > 16 ? `GST allows 16 characters at most; this format makes ${sample.length} (${sample}).` : null;
}

/** True when a typed number could also come out of the site's own row of numbers. */
export function fitsFormat(number: string, format: string) {
  const fixed = (s: string) => s.replace(/[^A-Za-z0-9]/g, "\\$&");
  return new RegExp(`^${format.split(/(\{fy\}|\{number\})/).map(p => (p === "{fy}" ? "\\d\\d-\\d\\d" : p === "{number}" ? "\\d+" : fixed(p))).join("")}$`, "i").test(number);
}

/** What still has to be filled in at Invoice setup before anything can be approved. `own`: the PDF is uploaded, so only the GSTIN is needed, to split the tax. */
export function setupMissing(s: InvoiceSetup, own = false): string[] {
  if (own) return isValidGstin(s.gstin) ? [] : ["company GSTIN"];
  return [
    !s.name && "company name", !s.address && "company address", !isValidGstin(s.gstin) && "company GSTIN", !isHsn(s.hsn) && "HSN code",
  ].filter((x): x is string => !!x);
}

/** What stops this draft from being approved, in words. `own`: the PDF is uploaded, so the HSN codes are on that. */
export function draftProblems(d: InvoiceDraft, own = false): string[] {
  const lines = d.lines.filter(l => l.qty > 0);
  return [
    !d.buyer.name.trim() && "Enter the customer’s name.",
    !d.buyer.address.trim() && "Enter the customer’s address.",
    !!d.buyer.gstin && !isValidGstin(d.buyer.gstin) && "The customer’s GSTIN is not valid. Correct it, or leave it empty.",
    !!d.buyer.gstin && isValidGstin(d.buyer.gstin) && !!d.buyer.state && d.buyer.gstin.slice(0, 2) !== d.buyer.state && "The billing state does not match the first two digits of the customer’s GSTIN.",
    !stateName(d.buyer.state) && "Pick the billing state.",
    !stateName(d.ship.state) && "Pick the delivery state.",
    !stateName(d.placeOfSupply) && "Pick the place of supply.",
    !lines.length && "The invoice has nothing on it.",
    !own && lines.some(l => !isHsn(l.hsn)) && "Each line needs an HSN code of 6 or 8 digits.",
  ].filter((x): x is string => !!x);
}

/* ---------- the government's e-invoice ---------- */

const isPin = (s: string) => /^[1-9]\d{5}$/.test(s.trim());
/** What the government's system refuses, on top of draftProblems. Only for a customer with a GSTIN. */
export function eInvoiceProblems(d: Pick<InvoiceDraft, "buyer" | "ship">, seller: Pick<InvoiceSetup, "city" | "pincode">): string[] {
  const party = (p: Party, who: string) => [
    p.name.trim().length < 3 && `The ${who} name needs 3 letters at least.`,
    p.city.trim().length < 3 && `The ${who} city needs 3 letters at least.`,
    !isPin(p.pincode) && `The ${who} pincode needs 6 digits.`,
  ];
  return [
    (seller.city.trim().length < 3 || !isPin(seller.pincode)) && "Fill in the company city and pincode in Invoice setup.",
    ...party(d.buyer, "billing"), ...party(d.ship, "delivery"),
  ].filter((x): x is string => !!x);
}

/** The document as the government's system (IRP) wants it: NIC schema 1.1. Dates are dd/mm/yyyy. */
export function eInvoiceBody(x: { kind: InvoiceKind; number: string; date: string; final: FinalInvoice; seller: Pick<InvoiceSetup, "city" | "pincode">; /** credit notes */ against?: { number: string; date: string } }) {
  const f = x.final, r = (paise: number) => paise / 100;
  // " and \ are not allowed
  const clean = (s: string, max: number) => s.replace(/["\\]/g, "").replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  const address = (s: string) => {
    const all = clean(s, 200);
    if (all.length <= 100) return { Addr1: all };
    const space = all.lastIndexOf(" ", 100), at = space > 0 ? space : 100, rest = all.slice(at).trim().slice(0, 100);
    return { Addr1: all.slice(0, at).trim(), ...(rest.length >= 3 && { Addr2: rest }) };
  };
  const place = (p: Party) => ({ LglNm: clean(p.name, 100), ...address(p.address), Loc: clean(p.city, 50), Pin: Number(p.pincode), Stcd: p.state });
  const elsewhere = (["name", "address", "city", "pincode", "state"] as const).some(k => f.ship[k] !== f.buyer[k]);
  return {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: x.kind === "invoice" ? "INV" : "CRN", No: x.number, Dt: x.date },
    SellerDtls: { Gstin: f.seller.gstin, LglNm: clean(f.seller.name, 100), ...address(f.seller.address), Loc: clean(x.seller.city, 50), Pin: Number(x.seller.pincode), Stcd: f.seller.gstin.slice(0, 2) },
    BuyerDtls: { Gstin: f.buyer.gstin, ...place(f.buyer), Pos: f.placeOfSupply },
    ...(elsewhere && { ShipDtls: place(f.ship) }),
    ItemList: f.lines.map((l, i) => ({
      SlNo: String(i + 1), PrdDesc: clean(l.description, 300), /* codes of services start with 99 */ IsServc: l.hsn.startsWith("99") ? "Y" : "N", HsnCd: l.hsn,
      // a price reduction takes back no pouches, only money
      Qty: l.qty, Unit: l.unit, UnitPrice: Math.round((l.taxable / (l.qty || 1)) * 10) / 1000, TotAmt: r(l.taxable), AssAmt: r(l.taxable), GstRt: l.rate,
      CgstAmt: r(l.cgst), SgstAmt: r(l.sgst), IgstAmt: r(l.igst), TotItemVal: r(l.taxable + l.cgst + l.sgst + l.igst),
    })),
    ValDtls: { AssVal: r(f.totals.taxable), CgstVal: r(f.totals.cgst), SgstVal: r(f.totals.sgst), IgstVal: r(f.totals.igst), RndOffAmt: r(f.totals.roundOff), TotInvVal: r(f.totals.total) },
    ...(x.against && { RefDtls: { PrecDocDtls: [{ InvNo: x.against.number, InvDt: x.against.date }] } }),
  };
}

/** The GST percentage an order was charged at, read back from its amounts (which are rounded to whole rupees). */
export function rateOf(subtotal: number, gst: number) {
  if (!subtotal || !gst) return 0;
  const usual = [5, 12, 18, 28, 40, 3, 0.25].find(r => Math.round((subtotal * r) / 10_000) * 100 === gst);
  return usual ?? Math.round((gst / subtotal) * 1000) / 10;
}
/** The part before GST of an amount that has GST inside it. */
export const withoutGst = (amount: number, rate: number) => Math.round((amount * 100) / (100 + rate));

const taxOn = (taxable: number, rate: number, inState: boolean) => {
  if (!inState) return { cgst: 0, sgst: 0, igst: Math.round((taxable * rate) / 100) };
  const half = Math.round((taxable * rate) / 200);
  return { cgst: half, sgst: half, igst: 0 };
};
const add = (lines: TaxLine[], k: "taxable" | "cgst" | "sgst" | "igst") => lines.reduce((n, l) => n + l[k], 0);
export const sumLines = (lines: TaxLine[], roundOff = 0): Totals => {
  const t = { taxable: add(lines, "taxable"), cgst: add(lines, "cgst"), sgst: add(lines, "sgst"), igst: add(lines, "igst") };
  return { ...t, roundOff, total: t.taxable + t.cgst + t.sgst + t.igst + roundOff };
};

/**
 * The tax on every line. The shop rounds GST to whole rupees, so an unchanged order ends on exactly what the customer was
 * charged (`charged`), with the few paise in between shown as round off. Once a quantity is changed the total goes to
 * the nearest rupee.
 */
export function computeInvoice(draft: Pick<InvoiceDraft, "lines" | "placeOfSupply">, sellerState: string, charged: number): { lines: TaxLine[]; totals: Totals } {
  const inState = draft.placeOfSupply === sellerState;
  const lines = draft.lines.filter(l => l.qty > 0).map(l => {
    const taxable = Math.round((l.amount * l.qty) / l.baseQty);
    return { description: l.description, hsn: l.hsn, unit: l.unit, rate: l.rate, qty: l.qty, taxable, ...taxOn(taxable, l.rate, inState) };
  });
  const exact = sumLines(lines).total;
  const same = draft.lines.every(l => l.qty === l.baseQty) && Math.abs(charged - exact) <= 52 * Math.max(lines.length, 1);
  return { lines, totals: sumLines(lines, (same ? charged : Math.round(exact / 100) * 100) - exact) };
}

/* ---------- credit notes ---------- */

export type CreditInput = { how: "all" } | { how: "pouches"; qty: number[] } | { how: "amount"; amount: number };
type Earlier = Pick<FinalInvoice, "lines" | "totals" | "corrects">;

/** What is left of an invoice after the credit notes already made for it. */
export function leftOf(inv: Pick<FinalInvoice, "lines" | "totals">, earlier: Earlier[]) {
  const lines = inv.lines.map((l, i) => {
    const back = earlier.flatMap(c => c.lines.filter((_, k) => c.corrects?.from[k] === i));
    const minus = (k: "qty" | "taxable" | "cgst" | "sgst" | "igst") => l[k] - back.reduce((n, b) => n + b[k], 0);
    return { ...l, qty: minus("qty"), taxable: minus("taxable"), cgst: minus("cgst"), sgst: minus("sgst"), igst: minus("igst") };
  });
  const total = inv.totals.total - earlier.reduce((n, c) => n + c.totals.total, 0);
  return { lines, total };
}

/** The lines of a credit note: everything left, some pouches, or an amount with GST (a price reduction). Throws a message to show. */
export function creditLines(inv: Pick<FinalInvoice, "lines" | "totals">, earlier: Earlier[], input: CreditInput): { lines: TaxLine[]; from: number[]; totals: Totals; closes: boolean } {
  const left = leftOf(inv, earlier);
  if (left.total <= 0) throw new Error("This invoice is already credited in full.");
  const everything = input.how === "all" || (input.how === "amount" && input.amount === left.total)
    || (input.how === "pouches" && left.lines.every((l, i) => (input.qty[i] ?? 0) === l.qty));
  if (everything) {
    const kept = left.lines.map((l, i) => ({ l, i })).filter(({ l }) => l.taxable + l.cgst + l.sgst + l.igst > 0);
    const lines = kept.map(k => k.l);
    return { lines, from: kept.map(k => k.i), totals: sumLines(lines, left.total - sumLines(lines).total), closes: true };
  }
  if (input.how === "amount") {
    if (input.amount <= 0) throw new Error("Enter the amount to credit.");
    if (input.amount > left.total) throw new Error("That is more than what is left on this invoice.");
    const worth = (l: TaxLine) => l.taxable + l.cgst + l.sgst + l.igst, sum = left.lines.reduce((n, l) => n + worth(l), 0);
    const parts = left.lines.map((l, i) => {
      const taxable = Math.min(l.taxable, withoutGst((input.amount * worth(l)) / sum, l.rate));
      return { l: { ...l, qty: 0, taxable, ...taxOn(taxable, l.rate, inv.totals.igst === 0) }, i };
    }).filter(p => p.l.taxable > 0);
    const lines = parts.map(p => p.l);
    return { lines, from: parts.map(p => p.i), totals: sumLines(lines, input.amount - sumLines(lines).total), closes: false };
  }
  const parts = left.lines.map((l, i) => {
    const qty = (input as { qty: number[] }).qty[i] ?? 0, was = inv.lines[i];
    if (qty < 0 || qty > l.qty) throw new Error(`Line ${i + 1}: at most ${l.qty.toLocaleString("en-IN")} can be credited.`);
    const taxable = qty === l.qty ? l.taxable : Math.min(l.taxable, Math.round((was.taxable * qty) / was.qty));
    return { l: { ...l, qty, taxable, ...taxOn(taxable, l.rate, inv.totals.igst === 0) }, i };
  }).filter(p => p.l.qty > 0);
  if (!parts.length) throw new Error("Enter how many pouches to credit.");
  const lines = parts.map(p => p.l), exact = sumLines(lines).total;
  // never more than what is left, whatever the rounding does
  return { lines, from: parts.map(p => p.i), totals: sumLines(lines, Math.min(0, left.total - exact)), closes: false };
}

/* ---------- words and figures ---------- */

/** ₹1,234.50: invoices always show the paise. */
export const rupees = (paise: number) => `${paise < 0 ? "-" : ""}₹${(Math.abs(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
  for (const [size, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const) {
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(" ");
  }
  return "";
}
export function amountInWords(paise: number) {
  const r = Math.floor(paise / 100), p = paise % 100;
  return `Rupees ${words(r) || "Zero"}${p ? ` and ${words(p)} Paise` : ""} Only`;
}
