import "server-only";
import ExcelJS from "exceljs";
import { listCustomers, listLeads, listOrders, type ListParams } from "./queries";
import { linePieces } from "@/lib/catalog";

/**
 * Excel downloads from the admin panel. Each export applies the same filters as the screen it was started from,
 * pages through every matching row, and writes rupees (not paise) with Indian date formats.
 */
export const EXPORT_KINDS = ["customers", "orders", "leads"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const rupees = (paise: number) => Math.round(paise) / 100;
const PAGE = 1000;
const MAX_ROWS = 100_000;

type Col = { header: string; key: string; width: number; style?: Partial<ExcelJS.Style> };
const money: Partial<ExcelJS.Style> = { numFmt: '"₹"#,##,##0.00' };
const date: Partial<ExcelJS.Style> = { numFmt: "dd-mmm-yyyy hh:mm" };

function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[]) {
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
const ist = (d: Date | null) => (d ? new Date(d.getTime() + 5.5 * 3600e3) : null);

export async function buildExport(kind: ExportKind, params: ListParams) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pouchwale Mini admin";
  wb.created = new Date();

  if (kind === "customers") {
    const ws = sheet(wb, "Customers", [
      { header: "Name", key: "name", width: 26 }, { header: "Mobile", key: "mobile", width: 14 }, { header: "Email", key: "email", width: 26 },
      { header: "First seen via", key: "source", width: 14 }, { header: "Orders", key: "orders", width: 9 },
      { header: "Total spent", key: "spent", width: 14, style: money }, { header: "Last order", key: "lastOrderAt", width: 18, style: date },
      { header: "Call-backs", key: "enquiries", width: 10 }, { header: "Times signed in", key: "signIns", width: 15 }, { header: "OTPs sent", key: "otpsSent", width: 11 }, { header: "First seen", key: "createdAt", width: 18, style: date },
      { header: "Last activity", key: "lastActivityAt", width: 18, style: date }, { header: "Notes", key: "notes", width: 40 },
    ]);
    for await (const r of pages(offset => listCustomers({ ...params, limit: PAGE, offset }))) {
      ws.addRow({
        name: r.customer.name ?? "", mobile: r.customer.mobile, email: r.customer.email ?? "", source: r.customer.source,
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
      { header: "GST number", key: "gstin", width: 17 }, { header: "Items", key: "items", width: 46 }, { header: "Pouches", key: "pieces", width: 9 },
      { header: "Subtotal", key: "subtotal", width: 13, style: money }, { header: "GST", key: "gst", width: 12, style: money },
      { header: "Shipping", key: "shipping", width: 11, style: money }, { header: "Total", key: "total", width: 14, style: money },
      { header: "Courier", key: "courier", width: 14 }, { header: "AWB", key: "awb", width: 16 }, { header: "Notes", key: "notes", width: 36 },
    ]);
    const lines = sheet(wb, "Order lines", [
      { header: "Order", key: "code", width: 13 }, { header: "Item", key: "description", width: 46 },
      { header: "Artwork file", key: "artwork", width: 24 }, { header: "Pouches", key: "qty", width: 9 },
      { header: "Per pouch", key: "perPiece", width: 11, style: money }, { header: "Line total", key: "total", width: 14, style: money },
    ]);
    for await (const o of pages(offset => listOrders({ ...params, limit: PAGE, offset }))) {
      ws.addRow({
        code: o.code, placedAt: ist(o.placedAt), status: o.status, payment: o.paymentStatus, name: o.contactName, mobile: o.mobile,
        address: o.address, city: o.city, pincode: o.pincode, gstin: o.gstin ?? "", items: o.items.map(i => i.description).join("; "), pieces: o.pieces,
        subtotal: rupees(o.subtotal), gst: rupees(o.gst), shipping: rupees(o.shipping), total: rupees(o.total),
        courier: o.courier ?? "", awb: o.awb ?? "", notes: o.internalNotes,
      });
      for (const i of o.items) {
        lines.addRow({ code: o.code, description: i.description, artwork: i.artworkName ?? "", qty: linePieces(i), perPiece: rupees(i.perPiece), total: rupees(i.total) });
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
      { header: "Will pack", key: "product", width: 28 }, { header: "Message", key: "message", width: 50 }, { header: "Notes", key: "notes", width: 36 },
    ]);
    for await (const l of pages(offset => listLeads({ ...params, limit: PAGE, offset }))) {
      ws.addRow({
        ref: l.ref, createdAt: ist(l.createdAt), status: l.status, name: l.name, phone: l.phone, verified: l.phoneVerified ? "Yes" : "No",
        email: l.email ?? "", topic: l.topic ?? "", address: l.address ?? "", pincode: l.pincode ?? "", product: l.product ?? "",
        message: l.message ?? "", notes: l.internalNotes,
        amount: l.amount ? rupees(l.amount) : "", paid: l.amount ? (l.paymentStatus === "paid" ? "Paid" : "Not paid") : "", paymentId: l.razorpayPaymentId ?? "",
      });
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
