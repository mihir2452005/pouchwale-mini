import "server-only";
import ExcelJS from "exceljs";
import { stateName } from "@/lib/invoice";
import { date, ist, money, rupees, sheet, type Col } from "./export";
import { issuedIn } from "./invoices";

/**
 * One month for the GST return: a sheet each for invoices to customers with a GSTIN (B2B), to those without (B2C),
 * credit notes, the totals per HSN code (apart for B2B and B2C, as the return asks), and the numbers used. Credit notes are positive in their own sheet and taken
 * off in the HSN totals.
 */
export async function gstFile(month: string) {
  const all = await issuedIn(month);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pouchwale Mini admin";
  wb.created = new Date();
  const day = { ...date, numFmt: "dd-mmm-yyyy" };
  const tax: Col[] = [
    { header: "GST %", key: "rate", width: 8 }, { header: "Taxable value", key: "taxable", width: 15, style: money }, { header: "CGST", key: "cgst", width: 13, style: money },
    { header: "SGST", key: "sgst", width: 13, style: money }, { header: "IGST", key: "igst", width: 13, style: money },
  ];
  const cols = (credit: boolean): Col[] => [
    { header: credit ? "Credit note" : "Invoice", key: "number", width: 19 }, { header: "Date", key: "at", width: 13, style: day },
    ...(credit ? [{ header: "Against invoice", key: "against", width: 19 }, { header: "Invoice date", key: "againstDate", width: 13 }, { header: "Reason", key: "reason", width: 32 }] : []),
    { header: "Customer", key: "name", width: 28 }, { header: "GSTIN", key: "gstin", width: 18 }, { header: "Place of supply", key: "place", width: 22 },
    ...tax, { header: "Round off", key: "roundOff", width: 11, style: money }, { header: credit ? "Total credited" : "Invoice total", key: "total", width: 15, style: money }, { header: "Order", key: "order", width: 13 }, { header: "IRN", key: "irn", width: 68 },
  ];
  const [b2b, b2c, notes] = [sheet(wb, "B2B", cols(false)), sheet(wb, "B2C", cols(false)), sheet(wb, "Credit notes", cols(true))];
  type Sum = { taxable: number; cgst: number; sgst: number; igst: number };
  const plus = (a: Sum, b: Sum, sign = 1) => { for (const k of ["taxable", "cgst", "sgst", "igst"] as const) a[k] += sign * b[k]; };
  const zero = (): Sum => ({ taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  const hsn = new Map<string, Sum & { b2b: boolean; hsn: string; unit: string; rate: number; qty: number }>();

  for (const { inv } of all) {
    const f = inv.final!, sign = inv.kind === "invoice" ? 1 : -1;
    const ws = inv.kind === "credit_note" ? notes : f.buyer.gstin ? b2b : b2c;
    const rates = new Map<number, Sum>();
    for (const l of f.lines) {
      plus(rates.get(l.rate) ?? rates.set(l.rate, zero()).get(l.rate)!, l);
      const b2b = !!f.buyer.gstin, key = `${b2b}|${l.hsn}|${l.unit}|${l.rate}`, h = hsn.get(key) ?? hsn.set(key, { b2b, hsn: l.hsn, unit: l.unit, rate: l.rate, qty: 0, ...zero() }).get(key)!;
      h.qty += sign * l.qty; plus(h, l, sign);
    }
    // one row per GST rate, as the return asks; the round off and total stand once, on the first
    [...rates].forEach(([rate, s], i) => ws.addRow({
      number: inv.number, at: ist(inv.issuedAt), against: f.corrects?.number, againstDate: f.corrects?.date, reason: f.corrects?.reason,
      name: f.buyer.name, gstin: f.buyer.gstin, place: `${f.placeOfSupply}-${stateName(f.placeOfSupply)}`, rate,
      taxable: rupees(s.taxable), cgst: rupees(s.cgst), sgst: rupees(s.sgst), igst: rupees(s.igst),
      ...(i === 0 && { roundOff: rupees(f.totals.roundOff), total: rupees(f.totals.total) }), order: f.order.code, irn: inv.own ? "On the uploaded PDF" : inv.irn,
    }));
  }
  for (const b2b of [true, false]) {
    const hs = sheet(wb, b2b ? "HSN B2B" : "HSN B2C", [{ header: "HSN", key: "hsn", width: 12 }, { header: "Unit", key: "unit", width: 8 }, { header: "Quantity", key: "qty", width: 12 }, ...tax]);
    for (const h of hsn.values()) if (h.b2b === b2b) hs.addRow({ ...h, taxable: rupees(h.taxable), cgst: rupees(h.cgst), sgst: rupees(h.sgst), igst: rupees(h.igst) });
  }
  const docs = sheet(wb, "Numbers used", [{ header: "Document", key: "kind", width: 24 }, { header: "First", key: "first", width: 20 }, { header: "Last", key: "last", width: 20 }, { header: "Count", key: "n", width: 9 }]);
  // uploaded ones have numbers of the company's own accounts, so they are counted apart
  for (const [kind, own, label] of [["invoice", false, "Invoices"], ["credit_note", false, "Credit notes"], ["invoice", true, "Invoices, uploaded"], ["credit_note", true, "Credit notes, uploaded"]] as const) {
    const some = all.filter(x => x.inv.kind === kind && x.inv.own === own);
    if (some.length) docs.addRow({ kind: label, first: some[0].inv.number, last: some.at(-1)!.inv.number, n: some.length });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
