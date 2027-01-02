import "server-only";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { codedItems, itemCodesByOrder, posByOrder } from "./item-codes";
import { listCustomers, listLeads, listOrders, listPayments, matchingIds, PAID_FOR, type ListParams } from "./queries";
import { listCustomerLogs, listPeople, type LogParams } from "./customer-logs";
import { LOG_KINDS, said } from "@/lib/customer-logs";
import { linePieces, PAYMENT_WORD, paymentState } from "@/lib/catalog";
import { customerNo } from "@/lib/customer-no";
import { STEP_LABEL } from "@/lib/journey";

/**
 * Excel downloads from the admin panel. Each export applies the same filters as the screen it was started from,
 * pages through every matching row, and writes rupees (not paise) with Indian date formats.
 * Rows go to a temporary file as they are read: a whole year of orders kept in memory would stop a small server.
 */
export const EXPORT_KINDS = ["customers", "orders", "leads", "payments", "logs"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const rupees = (paise: number) => Math.round(paise) / 100;
const PAGE = 500;
/** payments come from three tables together, which is slow to page through: fewer, bigger pages of short rows */
const PAYMENTS_PAGE = 5000;
const MAX_ROWS = 100_000;

export type Col = { header: string; key: string; width: number; style?: Partial<ExcelJS.Style> };
export const money: Partial<ExcelJS.Style> = { numFmt: '"₹"#,##,##0.00' };
export const date: Partial<ExcelJS.Style> = { numFmt: "dd-mmm-yyyy hh:mm" };

type Writer = ExcelJS.stream.xlsx.WorkbookWriter;

export function sheet(wb: ExcelJS.Workbook | Writer, name: string, cols: Col[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols;
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FF111111" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD23F" } };
  head.border = { bottom: { style: "medium", color: { argb: "FF111111" } } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

/** Reads the chosen rows a few at a time, in their order. */
async function* rowsOf<T>(ids: string[], fetch: (p: ListParams) => Promise<{ rows: T[] }>) {
  for (let i = 0; i < ids.length; i += PAGE) yield* (await fetch({ ids: ids.slice(i, i + PAGE), limit: PAGE })).rows;
}

/** IST wall-clock time, so Excel shows the time the team saw it happen. */
export const ist = (d: Date | null) => (d ? new Date(d.getTime() + 5.5 * 3600e3) : null);

/** Writes the Excel file and returns where it is; the caller deletes it once it is sent. */
export async function buildExport(kind: ExportKind, params: ListParams & LogParams) {
  const file = path.join(tmpdir(), `pwm-export-${randomUUID()}.xlsx`);
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useStyles: true, creator: "Pouchwale Mini admin", created: new Date() } as ConstructorParameters<typeof ExcelJS.stream.xlsx.WorkbookWriter>[0]);
  try {
    await writeRows(wb, kind, params);
    await wb.commit();
    return file;
  } catch (err) {
    await rm(file, { force: true }).catch(() => {}); // Windows may still hold it
    throw err;
  }
}

async function writeRows(wb: Writer, kind: ExportKind, params: ListParams & LogParams) {
  const ids = kind === "payments" || kind === "logs" ? [] : await matchingIds(kind, params, MAX_ROWS);
  if (kind === "customers") {
    const ws = sheet(wb, "Customers", [
      { header: "Name", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 15 }, { header: "Mobile", key: "mobile", width: 14 }, { header: "Email", key: "email", width: 26 },
      { header: "First seen via", key: "source", width: 14 }, { header: "Orders", key: "orders", width: 9 },
      { header: "Total spent", key: "spent", width: 14, style: money }, { header: "Last order", key: "lastOrderAt", width: 18, style: date },
      { header: "Sample kits", key: "enquiries", width: 12 }, { header: "Times signed in", key: "signIns", width: 15 }, { header: "OTPs sent", key: "otpsSent", width: 11 }, { header: "First seen", key: "createdAt", width: 18, style: date },
      { header: "Last seen", key: "lastSeen", width: 18, style: date }, { header: "Stopped at", key: "at", width: 24 }, { header: "Minutes on site", key: "minutes", width: 15 }, { header: "Notes", key: "notes", width: 40 },
    ]);
    for await (const r of rowsOf(ids, listCustomers)) {
      ws.addRow({
        name: r.customer.name ?? "", id: customerNo(r.customer.number), mobile: r.customer.mobile, email: r.customer.email ?? "", source: r.customer.source,
        orders: r.orders, spent: rupees(r.spent), lastOrderAt: ist(r.lastOrderAt ? new Date(r.lastOrderAt) : null),
        enquiries: r.enquiries, signIns: r.signIns, otpsSent: r.otpsSent, createdAt: ist(r.customer.createdAt), lastSeen: ist(new Date(r.lastSeen)), at: r.at ? STEP_LABEL[r.at] : "", minutes: Math.round(r.siteMs / 6000) / 10, notes: r.customer.notes,
      }).commit();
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
    const withCodes = async (p: ListParams) => {
      const { rows } = await listOrders(p);
      const ids = rows.map(o => o.id), [codes, pos] = await Promise.all([itemCodesByOrder(ids), posByOrder(ids)]);
      return { rows: rows.map(o => ({ ...o, pos: pos.get(o.id) ?? [], coded: codedItems(o.items, codes.get(o.id)).filter(d => d.code) })) };
    };
    for await (const o of rowsOf(ids, withCodes)) {
      ws.addRow({
        code: o.code, placedAt: ist(o.placedAt), status: o.status, payment: o.paymentStatus === "paid" ? PAYMENT_WORD[paymentState({ paid: true, amount: o.total, refunded: o.refunded })].toLowerCase() : o.paymentStatus, name: o.contactName, mobile: o.mobile,
        address: o.address, city: o.city, pincode: o.pincode, gstin: o.gstin ?? "", items: o.items.map(i => i.description).join("; "), codes: o.coded.map(d => d.code).join(", "), po: o.poNumber ?? o.pos.map(p => p.number).join(", "), poDate: o.poDate ?? [...new Set(o.pos.map(p => p.date))].join(", "), pieces: o.pieces,
        subtotal: rupees(o.subtotal), gst: rupees(o.gst), shipping: rupees(o.shipping), total: rupees(o.total),
        courier: o.courier ?? "", awb: o.awb ?? "", notes: o.internalNotes,
      }).commit();
    }
    // one sheet after the other: a second one started now would wait in memory until the first is finished
    ws.commit();
    const lines = sheet(wb, "Order lines", [
      { header: "Order", key: "code", width: 13 }, { header: "Item", key: "description", width: 46 }, { header: "Item codes", key: "codes", width: 24 },
      { header: "Artwork file", key: "artwork", width: 24 }, { header: "Pouches", key: "qty", width: 9 },
      { header: "Per pouch", key: "perPiece", width: 11, style: money }, { header: "Line total", key: "total", width: 14, style: money },
    ]);
    for await (const o of rowsOf(ids, withCodes)) {
      for (const [line, i] of o.items.entries()) {
        lines.addRow({ code: o.code, description: i.description, codes: o.coded.filter(d => d.line === line).map(d => d.code).join(", "), artwork: i.artworkName ?? "", qty: linePieces(i), perPiece: rupees(i.perPiece), total: rupees(i.total) }).commit();
      }
    }
  }

  if (kind === "leads") {
    const ws = sheet(wb, "Sample kits", [
      { header: "Reference", key: "ref", width: 14 }, { header: "Received", key: "createdAt", width: 18, style: date },
      { header: "Status", key: "status", width: 11 }, { header: "Name", key: "name", width: 24 }, { header: "Mobile", key: "phone", width: 13 },
      { header: "Mobile verified", key: "verified", width: 9 }, { header: "Email", key: "email", width: 26 },
      { header: "About", key: "topic", width: 22 }, { header: "Address", key: "address", width: 40 }, { header: "Pincode", key: "pincode", width: 9 },
      { header: "Shipping", key: "amount", width: 11, style: money }, { header: "Shipping payment", key: "paid", width: 16 }, { header: "Razorpay payment", key: "paymentId", width: 22 },
      { header: "Will pack", key: "product", width: 28 }, { header: "Sent on", key: "sentAt", width: 18, style: date }, { header: "Courier", key: "courier", width: 16 }, { header: "Tracking number", key: "awb", width: 20 },
      { header: "Message", key: "message", width: 50 }, { header: "Notes", key: "notes", width: 36 },
    ]);
    for await (const l of rowsOf(ids, listLeads)) {
      ws.addRow({
        ref: l.ref, createdAt: ist(l.createdAt), status: l.status, name: l.name, phone: l.phone, verified: l.phoneVerified ? "Yes" : "No",
        email: l.email ?? "", topic: l.topic ?? "", address: l.address ?? "", pincode: l.pincode ?? "", product: l.product ?? "",
        message: l.message ?? "", notes: l.internalNotes,
        amount: l.amount ? rupees(l.amount) : "", paid: l.amount ? PAYMENT_WORD[paymentState({ paid: l.paymentStatus === "paid", amount: l.amount, refunded: l.refunded })] : "", paymentId: l.razorpayPaymentId ?? "",
        sentAt: l.sentAt ? ist(l.sentAt) : "", courier: l.courier ?? "", awb: l.awb ?? "",
      }).commit();
    }
  }

  if (kind === "logs") {
    const to = params.to ?? new Date(); // entries that come in meanwhile would move the pages
    const people = sheet(wb, "Customers", [
      { header: "Customer", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 13 }, { header: "Mobile", key: "mobile", width: 14 }, { header: "Last did", key: "last", width: 34 }, { header: "When", key: "at", width: 18, style: date },
      { header: "Orders", key: "orders", width: 9 }, { header: "Payments", key: "paid", width: 10 }, { header: "Failed payments", key: "failed", width: 16 }, { header: "Messages", key: "messages", width: 10 }, { header: "Sample kits", key: "kits", width: 12 }, { header: "Times signed in", key: "signIns", width: 15 },
    ]);
    for (let offset = 0; offset < MAX_ROWS; offset += PAYMENTS_PAGE) {
      const { rows } = await listPeople({ ...params, to, limit: PAYMENTS_PAGE, offset });
      for (const r of rows) people.addRow({ name: r.name ?? "", id: customerNo(r.customerNumber), mobile: r.mobile, last: said(r.kind, r.what), at: ist(r.at), orders: r.orders, paid: r.paid, failed: r.failed, messages: r.messages, kits: r.kits, signIns: r.signIns }).commit();
      if (rows.length < PAYMENTS_PAGE) break;
    }
    people.commit();
    const ws = sheet(wb, "Everything they did", [
      { header: "Date and time", key: "at", width: 18, style: date }, { header: "Customer", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 13 }, { header: "Mobile", key: "mobile", width: 14 },
      { header: "Type", key: "kind", width: 20 }, { header: "What happened", key: "what", width: 32 }, { header: "Details", key: "detail", width: 70 }, { header: "Order", key: "order", width: 13 },
    ]);
    for (let offset = 0; offset < MAX_ROWS; offset += PAYMENTS_PAGE) {
      const { rows } = await listCustomerLogs({ ...params, to, limit: PAYMENTS_PAGE, offset });
      for (const r of rows) ws.addRow({ at: ist(r.at), name: r.name ?? "", id: customerNo(r.customerNumber), mobile: r.mobile, kind: LOG_KINDS[r.kind], what: said(r.kind, r.what), detail: r.detail, order: r.orderCode ?? "" }).commit();
      if (rows.length < PAYMENTS_PAGE) break;
    }
  }

  if (kind === "payments") {
    const ws = sheet(wb, "Payments", [
      { header: "Customer name", key: "name", width: 26 }, { header: "Customer ID", key: "id", width: 15 }, { header: "GST number", key: "gstin", width: 19 },
      { header: "Razorpay order ID", key: "rzpOrder", width: 26 }, { header: "Razorpay payment ID", key: "rzpPayment", width: 26 },
      { header: "Amount", key: "amount", width: 15, style: money }, { header: "Refunded", key: "refunded", width: 15, style: money }, { header: "Payment", key: "paid", width: 14 },
      { header: "Date", key: "at", width: 18, style: date }, { header: "Paid for", key: "kind", width: 20 },
      { header: "Order / reference", key: "ref", width: 18 }, { header: "Mobile", key: "mobile", width: 14 },
    ]);
    let sum = 0;
    for (let offset = 0; offset < MAX_ROWS; offset += PAYMENTS_PAGE) {
      const { rows } = await listPayments({ ...params, limit: PAYMENTS_PAGE, offset });
      for (const r of rows) {
        if (r.paid) sum += r.amount - r.refunded;
        ws.addRow({
          name: r.name, id: customerNo(r.customerNumber), gstin: r.gstin ?? "", rzpOrder: r.razorpayOrderId ?? "", rzpPayment: r.razorpayPaymentId ?? "",
          amount: rupees(r.amount), refunded: r.refunded ? rupees(r.refunded) : "", paid: PAYMENT_WORD[paymentState(r)], at: ist(r.at), kind: PAID_FOR[r.kind],
          ref: r.orderCode && r.orderCode !== r.ref ? `${r.orderCode} / ${r.ref}` : r.ref, mobile: r.mobile,
        }).commit();
      }
      if (rows.length < PAYMENTS_PAGE) break;
    }
    // after an empty row, so sorting or filtering the list in Excel leaves the total alone
    ws.addRow({}).commit();
    const total = ws.addRow({ name: "Total received, less refunds", amount: rupees(sum) });
    total.font = { bold: true };
    total.commit();
  }
}
