import "server-only";
import ExcelJS from "exceljs";
import { codedItems, itemCodesByOrder, posByOrder } from "./item-codes";
import { listCustomers, listLeads, listOrders, listPayments, PAID_FOR, type ListParams } from "./queries";
import { linePieces } from "@/lib/catalog";
import { customerNo } from "@/lib/customer-no";

/**
 * Excel downloads from the admin panel. Each export applies the same filters as the screen it was started from,
 * pages through every matching row, and writes rupees (not paise) with Indian date formats.
 */
export const EXPORT_KINDS = ["customers", "orders", "leads", "payments"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const rupees = (paise: number) => Math.round(paise) / 100;
const PAGE = 1000;
const MAX_ROWS = 100_000;

export type Col = { header: string; key: string; width: number; style?: Partial<ExcelJS.Style> };
export const money: Partial<ExcelJS.Style> = { numFmt: '"₹"#,##,##0.00' };
export const date: Partial<ExcelJS.Style> = { numFmt: "dd-mmm-yyyy hh:mm" };

export function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols;
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FF111111" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD23F" } };
  head.border = { bottom: { style: "medium", color: { argb: "FF111111" } } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

async function* pages<T>(fetch: (offset: number) => Promise<{ rows: T[] }>) {
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { rows } = await fetch(offset);
    yield* rows;
    if (rows.length < PAGE) return;
  }
}

/** IST wall-clock time, so Excel shows the time the team saw it happen. */
export const ist = (d: Date | null) => (d ? new Date(d.getTime() + 5.5 * 3600e3) : null);

export async function buildExport(kind: ExportKind, params: ListParams) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pouchwale Mini admin";
  wb.created = new Date();

  if (kind === "customers") {
    const ws = sheet(wb, "Customers", [
      { header: "Name", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 15 }, { header: "Mobile", key: "mobile", width: 14 }, { header: "Email", key: "email", width: 26 },
      { header: "First seen via", key: "source", width: 14 }, { header: "Orders", key: "orders", width: 9 },
      { header: "Total spent", key: "spent", width: 14, style: money }, { header: "Last order", key: "lastOrderAt", width: 18, style: date },
      { header: "Call-backs", key: "enquiries", width: 10 }, { header: "Times signed in", key: "signIns", width: 15 }, { header: "OTPs sent", key: "otpsSent", width: 11 }, { header: "First seen", key: "createdAt", width: 18, style: date },
      { header: "Last activity", key: "lastActivityAt", width: 18, style: date }, { header: "Notes", key: "notes", width: 40 },
    ]);
    for await (const r of pages(offset => listCustomers({ ...params, limit: PAGE, offset }))) {
      ws.addRow({
        name: r.customer.name ?? "", id: customerNo(r.customer.id), mobile: r.customer.mobile, email: r.customer.email ?? "", source: r.customer.source,
        orders: r.orders, spent: rupees(r.spent), lastOrderAt: ist(r.lastOrderAt ? new Date(r.lastOrderAt) : null),
        enquiries: r.enquiries, signIns: r.signIns, otpsSent: r.otpsSent, createdAt: ist(r.customer.createdAt), lastActivityAt: ist(r.customer.lastActivityAt), notes: r.customer.notes,
      });
    }
  }

  if (kind === "orders") {
    const ws = sheet(wb, "Orders", [
      { header: "Order", key: "code", width: 13 }, { header: "Placed", key: "placedAt", width: 18, style: date },
      { header: "Status", key: "status", width: 16 }, { header: "Payment", key: "payment", width: 14 },
      { header: "Customer", key: "name", width: 24 }, { header: "Mobile", key: "mobile", width: 13 },
      { header: "Address", key: "address", width: 40 }, { header: "City", key: "city", width: 16 }, { header: "Pincode", key: "pincode", width: 9 },
      { header: "GST number", key: "gstin", width: 17 }, { header: "Items", key: "items", width: 46 }, { header: "Item codes", key: "codes", width: 24 }, { header: "PO number", key: "po", width: 14 }, { header: "PO date", key: "poDate", width: 12 }, { header: "Pouches", key: "pieces", width: 9 },
      { header: "Subtotal", key: "subtotal", width: 13, style: money }, { header: "GST", key: "gst", width: 12, style: money },
      { header: "Shipping", key: "shipping", width: 11, style: money }, { header: "Total", key: "total", width: 14, style: money },
      { header: "Courier", key: "courier", width: 14 }, { header: "AWB", key: "awb", width: 16 }, { header: "Notes", key: "notes", width: 36 },
    ]);
    const lines = sheet(wb, "Order lines", [
      { header: "Order", key: "code", width: 13 }, { header: "Item", key: "description", width: 46 }, { header: "Item codes", key: "codes", width: 24 },
      { header: "Artwork file", key: "artwork", width: 24 }, { header: "Pouches", key: "qty", width: 9 },
      { header: "Per pouch", key: "perPiece", width: 11, style: money }, { header: "Line total", key: "total", width: 14, style: money },
    ]);
    const withCodes = async (offset: number) => {
      const { rows } = await listOrders({ ...params, limit: PAGE, offset });
      const ids = rows.map(o => o.id), [codes, pos] = await Promise.all([itemCodesByOrder(ids), posByOrder(ids)]);
      return { rows: rows.map(o => ({ ...o, pos: pos.get(o.id) ?? [], coded: codedItems(o.items, codes.get(o.id)).filter(d => d.code) })) };
    };
    for await (const o of pages(withCodes)) {
      ws.addRow({
        code: o.code, placedAt: ist(o.placedAt), status: o.status, payment: o.paymentStatus, name: o.contactName, mobile: o.mobile,
        address: o.address, city: o.city, pincode: o.pincode, gstin: o.gstin ?? "", items: o.items.map(i => i.description).join("; "), codes: o.coded.map(d => d.code).join(", "), po: o.poNumber ?? o.pos.map(p => p.number).join(", "), poDate: o.poDate ?? [...new Set(o.pos.map(p => p.date))].join(", "), pieces: o.pieces,
        subtotal: rupees(o.subtotal), gst: rupees(o.gst), shipping: rupees(o.shipping), total: rupees(o.total),
        courier: o.courier ?? "", awb: o.awb ?? "", notes: o.internalNotes,
      });
      for (const [line, i] of o.items.entries()) {
        lines.addRow({ code: o.code, description: i.description, codes: o.coded.filter(d => d.line === line).map(d => d.code).join(", "), artwork: i.artworkName ?? "", qty: linePieces(i), perPiece: rupees(i.perPiece), total: rupees(i.total) });
      }
    }
  }

  if (kind === "leads") {
    const ws = sheet(wb, "Enquiries", [
      { header: "Reference", key: "ref", width: 14 }, { header: "Received", key: "createdAt", width: 18, style: date },
      { header: "Status", key: "status", width: 11 }, { header: "Name", key: "name", width: 24 }, { header: "Mobile", key: "phone", width: 13 },
      { header: "Mobile verified", key: "verified", width: 9 }, { header: "Email", key: "email", width: 26 },
      { header: "About", key: "topic", width: 22 }, { header: "Address", key: "address", width: 40 }, { header: "Pincode", key: "pincode", width: 9 },
      { header: "Shipping", key: "amount", width: 11, style: money }, { header: "Shipping payment", key: "paid", width: 16 }, { header: "Razorpay payment", key: "paymentId", width: 22 },
      { header: "Will pack", key: "product", width: 28 }, { header: "Sent on", key: "sentAt", width: 18, style: date }, { header: "Courier", key: "courier", width: 16 }, { header: "AWB number", key: "awb", width: 20 },
      { header: "Message", key: "message", width: 50 }, { header: "Notes", key: "notes", width: 36 },
    ]);
    for await (const l of pages(offset => listLeads({ ...params, limit: PAGE, offset }))) {
      ws.addRow({
        ref: l.ref, createdAt: ist(l.createdAt), status: l.status, name: l.name, phone: l.phone, verified: l.phoneVerified ? "Yes" : "No",
        email: l.email ?? "", topic: l.topic ?? "", address: l.address ?? "", pincode: l.pincode ?? "", product: l.product ?? "",
        message: l.message ?? "", notes: l.internalNotes,
        amount: l.amount ? rupees(l.amount) : "", paid: l.amount ? (l.paymentStatus === "paid" ? "Paid" : "Not paid") : "", paymentId: l.razorpayPaymentId ?? "",
        sentAt: l.sentAt ? ist(l.sentAt) : "", courier: l.courier ?? "", awb: l.awb ?? "",
      });
    }
  }

  if (kind === "payments") {
    const ws = sheet(wb, "Payments", [
      { header: "Customer name", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 15 }, { header: "GST number", key: "gstin", width: 19 },
      { header: "Razorpay order ID", key: "rzpOrder", width: 26 }, { header: "Razorpay payment ID", key: "rzpPayment", width: 26 },
      { header: "Amount", key: "amount", width: 15, style: money }, { header: "Refunded", key: "refunded", width: 15, style: money }, { header: "Payment", key: "paid", width: 11 },
      { header: "Date", key: "at", width: 18, style: date }, { header: "Paid for", key: "kind", width: 20 },
      { header: "Order / reference", key: "ref", width: 18 }, { header: "Mobile", key: "mobile", width: 14 },
    ]);
    let sum = 0;
    for await (const r of pages(offset => listPayments({ ...params, limit: PAGE, offset }))) {
      if (r.paid) sum += r.amount - r.refunded;
      ws.addRow({
        name: r.name, id: r.customerId ? customerNo(r.customerId) : "", gstin: r.gstin ?? "", rzpOrder: r.razorpayOrderId ?? "", rzpPayment: r.razorpayPaymentId ?? "",
        amount: rupees(r.amount), refunded: r.refunded ? rupees(r.refunded) : "", paid: r.paid ? "Paid" : "Not paid", at: ist(r.at), kind: PAID_FOR[r.kind],
        ref: r.orderCode && r.orderCode !== r.ref ? `${r.orderCode} / ${r.ref}` : r.ref, mobile: r.mobile,
      });
    }
    // after an empty row, so sorting or filtering the list in Excel leaves the total alone
    ws.addRow({});
    ws.addRow({ name: "Total received, less refunds", amount: rupees(sum) }).font = { bold: true };
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
