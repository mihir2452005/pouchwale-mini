import { KIND_LABEL, amountInWords, rupees, stateName, type FinalInvoice, type InvoiceKind, type Party } from "@/lib/invoice";
import { encode } from "uqr";
import { GREY, INK, WHITE, YELLOW, clean, pouchSheet } from "./pdf-pouch";

/**
 * The tax invoice and the credit note: a plain A4 page that prints well on any printer. It only draws what it is given,
 * so an approved invoice always comes out with the same details (invoices.ts keeps them as they were that day).
 */
export type InvoicePdf = FinalInvoice & {
  kind: InvoiceKind; number: string; date: string;
  /** the government's e-invoice number and signed QR code; must be on the invoice of a customer with a GSTIN */
  e?: { irn: string; ack: string | null; ackAt: string | null; qr: string } | null;
  ewayBill?: string | null;
};
export type Copy = "Original for recipient" | "Duplicate for transporter" | "Triplicate for supplier";

const L = 36, R = 559, W = R - L, PAD = 7, END = 796;
const HEAD = "#F6F6F1";

export async function invoicePdf(b: InvoicePdf, copies: (Copy | null)[], warning = ""): Promise<Buffer> {
  const { d, done, para, paraHeight, line } = await pouchSheet({ title: `${KIND_LABEL[b.kind]} ${b.number || "draft"}`, company: b.seller.name, logo: null, tag: "", colors: { background: WHITE, top: WHITE } });
  const cell = (x: number, y: number, w: number, h: number, fill = WHITE) => { d.rect(x, y, w, h).lineWidth(0.8).fillAndStroke(fill, INK); };
  const inState = b.totals.igst === 0;
  const label = (s: string, x: number, y: number, w: number) => line(s, x, y, w, "bold", 8, GREY);

  // columns: the tax ones depend on where the goods go
  const cols: { head: string; w: number; right?: boolean }[] = [
    { head: "No.", w: 24 }, { head: "Description", w: inState ? 157 : 189 }, { head: "HSN", w: 50 }, { head: "Qty", w: 58, right: true }, { head: "Rate", w: 48, right: true }, { head: "Taxable value", w: 72, right: true },
    ...(inState ? [{ head: "CGST", w: 57, right: true }, { head: "SGST", w: 57, right: true }] : [{ head: "IGST", w: 82, right: true }]),
  ];
  const at = cols.map((_, i) => L + cols.slice(0, i).reduce((n, c) => n + c.w, 0));
  const perUnit = (l: FinalInvoice["lines"][number]) => (l.qty ? `₹${(l.taxable / l.qty / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}` : "-");

  const page = (copy: Copy | null) => {
    const start = d.bufferedPageRange().count - 1;
    if (warning) line(warning, L, 26, W, "bold", 10, "#C41C5C", "center");
    line(KIND_LABEL[b.kind], L, 48, 250, "head", 24);
    if (copy) line(copy, R - 220, 48, 220, "bold", 9, INK, "right");
    let y = 68;

    // who sells, and the number and date
    const half = W / 2, inner = half - PAD * 2;
    const seller = [b.seller.address, b.seller.extra].filter(Boolean).join("\n");
    const facts: [string, string][] = [
      [b.kind === "invoice" ? "Invoice number" : "Credit note number", b.number || "Given on approval"], ["Date", b.date],
      ...(b.corrects ? [["Against invoice", `${b.corrects.number}, ${b.corrects.date}`] as [string, string]] : []),
      ["Order", `${b.order.code}, ${b.order.date}`], ["Place of supply", `${stateName(b.placeOfSupply)} (${b.placeOfSupply})`], ["Reverse charge", "No"],
      ...(b.ewayBill ? [["E-way bill", b.ewayBill] as [string, string]] : []),
    ];
    const sellerName = paraHeight(b.seller.name || "Company name not set", inner, "black", 12);
    const top = Math.max(PAD * 2 + sellerName + paraHeight(seller, inner, "body", 9) + 18, facts.length * 16 + PAD * 2);
    cell(L, y, half, top); cell(L + half, y, half, top);
    let sy = para(b.seller.name || "Company name not set", L + PAD, y + PAD, inner, "black", 12);
    sy = para(seller, L + PAD, sy, inner, "body", 9);
    line(`GSTIN ${b.seller.gstin || "not set"}`, L + PAD, sy + 9, inner, "bold", 9.5);
    facts.forEach(([k, v], i) => { label(k, L + half + PAD, y + PAD + 8 + i * 16, 92); line(v, L + half + 100, y + PAD + 8 + i * 16, half - 100 - PAD, "bold", 9.5); });
    y += top;

    // who buys, and where it goes
    const address = (p: Party) => [p.address, [p.city, p.pincode].filter(Boolean).join(" "), p.state && `${stateName(p.state)}, state code ${p.state}`].filter(Boolean).join("\n");
    const who = [["Bill to", b.buyer, b.buyer.gstin ? `GSTIN ${b.buyer.gstin}` : "GSTIN: not registered"], ["Deliver to", b.ship, ""]] as const;
    const tall = Math.max(...who.map(([, p, g]) => 22 + paraHeight(p.name, inner, "bold", 10.5) + paraHeight(address(p), inner, "body", 9) + (g ? 15 : 0) + PAD));
    who.forEach(([k, p, g], i) => {
      const x = L + i * half;
      cell(x, y, half, tall);
      label(k, x + PAD, y + 12, inner);
      const ay = para(address(p), x + PAD, para(p.name, x + PAD, y + 20, inner, "bold", 10.5), inner, "body", 9);
      if (g) line(g, x + PAD, ay + 8, inner, "bold", 9.5);
    });
    y += tall;

    if (b.e) {
      // about 4.4 cm: this code holds a lot of text, and has to be readable from paper
      const size = 124, h = size + PAD * 2, wide = W - size - PAD * 4, { data } = encode(b.e.qr, { ecc: "L", border: 0 }), dot = size / data.length;
      cell(L, y, W, h);
      label("E-invoice number (IRN)", L + PAD, y + 14, wide);
      line(b.e.irn, L + PAD, y + 28, wide, "bold", 9.5);
      [["Acknowledgement number", b.e.ack], ["Acknowledgement date", b.e.ackAt]].filter(f => f[1]).forEach(([k, s], i) => { label(k!, L + PAD, y + 52 + i * 30, wide); line(s!, L + PAD, y + 65 + i * 30, wide, "bold", 9.5); });
      // drawn as one shape, so no thin white lines show between the dots
      data.forEach((r, i) => r.forEach((on, k) => { if (on) d.rect(R - PAD - size + k * dot, y + PAD + i * dot, dot, dot); }));
      d.fill("#000000");
      y += h;
    }

    const nextPage = () => {
      d.addPage({ size: "A4", margin: 0 });
      line(`${KIND_LABEL[b.kind]} ${b.number}`, L, 44, W / 2, "bold", 10);
      y = 60;
    };
    const tableHead = () => {
      cell(L, y, W, 20, HEAD);
      cols.forEach((c, i) => line(c.head, at[i] + 4, y + 10, c.w - 8, "bold", 8, INK, c.right ? "right" : "left"));
      y += 20;
    };
    if (b.corrects) {
      const h = paraHeight(`Reason: ${b.corrects.reason}`, W - PAD * 2, "body", 9.5) + PAD * 2;
      cell(L, y, W, h);
      para(`Reason: ${b.corrects.reason}`, L + PAD, y + PAD, W - PAD * 2, "body", 9.5);
      y += h;
    }
    tableHead();
    b.lines.forEach((l, i) => {
      const h = Math.max(30, paraHeight(l.description, cols[1].w - 8, "body", 9) + 11);
      if (y + h > END - 20) { nextPage(); tableHead(); }
      cols.forEach((c, k) => { d.rect(at[k], y, c.w, h).lineWidth(0.5).stroke(INK); });
      const first = y + 11, second = y + 22, num = (k: number, s: string, mid = first, grey = false) => line(s, at[k] + 4, mid, cols[k].w - 8, grey ? "body" : "bold", grey ? 7.5 : 8.5, grey ? GREY : INK, "right");
      line(String(i + 1), at[0] + 4, first, cols[0].w - 8, "body", 8.5);
      para(l.description, at[1] + 4, y + 5, cols[1].w - 8, "body", 9);
      line(l.hsn, at[2] + 4, first, cols[2].w - 8, "body", 8.5);
      num(3, l.qty ? l.qty.toLocaleString("en-IN") : "-"); if (l.qty) num(3, l.unit, second, true);
      num(4, perUnit(l)); num(5, rupees(l.taxable));
      if (inState) { num(6, rupees(l.cgst)); num(6, `${l.rate / 2}%`, second, true); num(7, rupees(l.sgst)); num(7, `${l.rate / 2}%`, second, true); }
      else { num(6, rupees(l.igst)); num(6, `${l.rate}%`, second, true); }
      y += h;
    });

    // totals on the right; words and the bank on the left
    const sums: [string, string][] = [
      ["Taxable value", rupees(b.totals.taxable)], ...(inState ? [["CGST", rupees(b.totals.cgst)], ["SGST", rupees(b.totals.sgst)]] as [string, string][] : [["IGST", rupees(b.totals.igst)] as [string, string]]),
      ...(b.totals.roundOff ? [["Round off", rupees(b.totals.roundOff)] as [string, string]] : []),
    ];
    const sw = 214, lw = W - sw, left = lw - PAD * 2;
    const inWords = amountInWords(b.totals.total);
    const bank = b.seller.bank ? 18 + paraHeight(b.seller.bank, left, "body", 9) : 0;
    const sumH = Math.max(sums.length * 17 + 12 + 30, 24 + paraHeight(inWords, left, "bold", 9.5) + bank + PAD * 2);
    if (y + sumH > END) nextPage();
    cell(L, y, lw, sumH); cell(L + lw, y, sw, sumH);
    label("Total in words", L + PAD, y + 12, left);
    const wy = para(inWords, L + PAD, y + 20, left, "bold", 9.5);
    if (bank) { label("Bank details", L + PAD, wy + 12, left); para(b.seller.bank, L + PAD, wy + 20, left, "body", 9); }
    sums.forEach(([k, v], i) => { line(k, L + lw + PAD, y + 14 + i * 17, 90, "body", 9.5); line(v, R - PAD - 110, y + 14 + i * 17, 110, "bold", 9.5, INK, "right"); });
    cell(L + lw, y + sumH - 30, sw, 30, YELLOW);
    line(b.kind === "invoice" ? "Total" : "Total credited", L + lw + PAD, y + sumH - 15, 84, "bold", 10.5);
    line(rupees(b.totals.total), R - PAD - 120, y + sumH - 15, 120, "black", 14, INK, "right");
    y += sumH;

    // terms, and room to sign
    const termsH = b.seller.terms ? 22 + paraHeight(b.seller.terms, left, "body", 8.5) + PAD : 0;
    const signH = Math.max(76, termsH);
    if (y + signH > END) nextPage();
    cell(L, y, lw, signH); cell(L + lw, y, sw, signH);
    if (b.seller.terms) { label("Terms", L + PAD, y + 12, left); para(b.seller.terms, L + PAD, y + 20, left, "body", 8.5); }
    line(`For ${clean(b.seller.name)}`, L + lw + PAD, y + 13, sw - PAD * 2, "bold", 9);
    line(b.seller.signatory, L + lw + PAD, y + signH - 11, sw - PAD * 2, "body", 9, GREY);

    const count = d.bufferedPageRange().count - start;
    if (count > 1) for (let i = 0; i < count; i++) { d.switchToPage(start + i); line(`Page ${i + 1} of ${count}`, L, 818, W, "body", 8, GREY, "center"); }
    d.switchToPage(d.bufferedPageRange().count - 1);
  };

  copies.forEach((c, i) => { if (i) d.addPage({ size: "A4", margin: 0 }); page(c); });
  d.end();
  return done;
}
