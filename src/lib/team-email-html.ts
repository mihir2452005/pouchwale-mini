import { STAGES, STAGE_LABEL, type Stage } from "@/lib/production";
import { EMAIL_TEAM, teamNamed, type TeamEvent } from "@/lib/team-emails";

/**
 * The look of every email to the team: its plain text, laid out in coloured boxes with the details in rows. It is
 * read from the text itself, so emails the admin worded (Admin → Team emails) get the same look, and the text stays
 * in the email for apps that show no pictures. Nothing is left out: what is not a detail stays a sentence.
 */

type Row = { label: string; value: string; money?: boolean };
export type EmailBlock =
  | { kind: "text"; text: string }
  | { kind: "rows"; title: string; rows: Row[] }
  | { kind: "list"; title: string; items: string[] }
  | { kind: "words"; title: string; text: string }
  | { kind: "button"; label: string; link: string };

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const GROUPS: [title: string, labels: RegExp][] = [
  ["Customer", /^(customer|mobile|email|address|gstin|new address|old address|interested in|topic|reference)$/i],
  ["Job", /^(stage|item code|po|order|dispatch by)$/i],
  ["Make", /^(make|pouch|variant|size|pouches|layer \d+)$/i],
  ["Payment", /^(subtotal|gst|shipping|total|total with gst|received|amount|for|payment|payment id|razorpay payment)$/i],
  ["Parcel", /^(courier|awb number)$/i],
];
const MONEY = /^(subtotal|gst|shipping|total|total with gst|received|amount)$/i;

export const EMAIL_ITEM = /^(?:- |\d+\. )/;
/** "Mobile: 90000 00000". A warning in capitals ("STORAGE IS NEARLY FULL: ...") is a sentence. */
function rowOf(line: string): Row | null {
  const m = !EMAIL_ITEM.test(line) && /^([^:\n]{1,32}):\s+(\S.*)$/.exec(line);
  return m && !/^[A-Z ]{8,}$/.test(m[1]) ? { label: m[1].trim(), value: m[2].trim() } : null;
}

/** One line of the text as the rows it holds: an order with its customer, a pouch with its variant, the sum of an order. */
export function emailRow(line: string): Row[] | null {
  const sum = /^Subtotal (\S+) \+ GST (\S+) \+ shipping (\S+) = (\S+)$/.exec(line);
  if (sum) return ["Subtotal", "GST", "Shipping", "Total"].map((label, i) => ({ label, value: sum[i + 1], money: true }));
  const row = rowOf(line);
  if (!row) return null;
  const order = row.label === "Order" && /^([A-Z][A-Z0-9-]*\d[A-Z0-9-]*), (.+)$/.exec(row.value);
  if (order) return [{ label: "Order", value: order[1] }, { label: "Customer", value: order[2] }];
  const variant = row.label === "Make" && /^(.+) \(variant (\d+ of \d+)\)$/.exec(row.value);
  if (variant) {
    // the count in the name is of all variants together; the job has its own
    const all = / · ([\d,]+ (?:pouches|pcs))$/.exec(variant[1]);
    return [{ label: "Pouch", value: all ? variant[1].slice(0, all.index) : variant[1] }, { label: "Variant", value: `${variant[2]}${all ? ` (${all[1]} in all)` : ""}` }];
  }
  const paid = /^(.+) \(Razorpay (\w+)\)$/.exec(row.value);
  if (paid) return [{ ...row, value: paid[1] }, { label: "Payment ID", value: paid[2] }];
  return [{ ...row, money: MONEY.test(row.label) && /^₹[\d,.]+$/.test(row.value) }];
}

const OPENS = [["/production/", "Open the job"], ["/orders/", "Open the order"], ["/invoices/", "Open the invoice"], ["/artwork/", "Open the artwork"]] as const;

const sentence = (s: string) => (/^[A-Z ]+$/.test(s) ? s[0] + s.slice(1).toLowerCase() : s);

/** `base`: only links into our own admin panel become a button; any other address stays words (a customer may have typed it). */
export function teamEmailBlocks(text: string, base: string | null): EmailBlock[] {
  const out: EmailBlock[] = [];
  for (const part of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = part.split("\n").map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let title = "";
    // a first line above a list or details, or one that ends in a colon, is the name of the box
    if (lines.length > 1 && !EMAIL_ITEM.test(lines[0]) && !emailRow(lines[0]) && (lines[0].endsWith(":") || EMAIL_ITEM.test(lines[1]) || /^[A-Z ]+$/.test(lines[0]))) title = sentence(lines.shift()!.replace(/:$/, ""));
    else if (lines.length > 1 && /^LATE: /.test(lines[0]) && EMAIL_ITEM.test(lines[1])) title = lines.shift()!;
    // a message or an address stays together, whatever is in it
    if (title && !EMAIL_ITEM.test(lines[0]) && (title === "Message" || !emailRow(lines[0]))) { out.push({ kind: "words", title, text: lines.join("\n") }); continue; }
    const named = title;
    let words: string[] = [];
    const flush = () => { if (words.length) out.push(title ? { kind: "words", title, text: words.join("\n") } : { kind: "text", text: words.join("\n") }); if (words.length) title = ""; words = []; };
    for (const line of lines) {
      const at = base ? line.lastIndexOf(base) : -1;
      if (base && at >= 0 && !/\s/.test(line.slice(at))) {
        flush();
        const label = line.slice(0, at).replace(/:?\s*$/, "");
        const short = label.length > 0 && label.length <= 30;
        if (label && !short) out.push({ kind: "text", text: `${label}.` });
        const link = line.slice(at);
        out.push({ kind: "button", label: short && label !== "Open it" ? label : OPENS.find(([path]) => link.includes(path))?.[1] ?? "Open it", link });
        continue;
      }
      if (EMAIL_ITEM.test(line)) {
        flush();
        const last = out.at(-1);
        if (last?.kind === "list" && last.title === named && line !== lines[0]) last.items.push(line);
        else out.push({ kind: "list", title: named, items: [line] });
        continue;
      }
      const rows = emailRow(line);
      if (!rows) { words.push(line); continue; }
      flush();
      for (const row of rows) {
        const note = /^Note( from \w+)?$/.test(row.label);
        const group = named || (note ? row.label : GROUPS.find(([, labels]) => labels.test(row.label))?.[0] ?? "Details");
        const box = out.find((b): b is Extract<EmailBlock, { kind: "rows" }> => b.kind === "rows" && b.title === group);
        const shown = note ? { ...row, label: "Note" } : row;
        if (box) box.rows.push(shown); else out.push({ kind: "rows", title: group, rows: [shown] });
      }
    }
    flush();
  }
  // only the customer's name: it goes with the order
  const isBox = (title: string) => (b: EmailBlock): b is Extract<EmailBlock, { kind: "rows" }> => b.kind === "rows" && b.title === title;
  const job = out.find(isBox("Job")), who = out.find(isBox("Customer"));
  if (job && who?.rows.length === 1 && who.rows[0].label === "Customer") {
    job.rows.splice(job.rows.findIndex(r => r.label === "Order") + 1, 0, who.rows[0]);
    out.splice(out.indexOf(who), 1);
  }
  return out;
}

/** The big line on top, and the word next to the logo. */
function headOf(subject: string, kind: string) {
  const told = subject.replace(/^Sample: /, "");
  const stage = STAGES.find(s => told.startsWith(`${STAGE_LABEL[s]}: `));
  const rest = stage ? told.slice(STAGE_LABEL[stage].length + 2).replace(/ \([^)]*\)$/, "") : told;
  const order = /^New order \S+: .*\((paid|not paid)\)$/.exec(rest);
  if (order) return { stage, tag: kind, head: `New order ${order[1]}` };
  const head = stage || /^(STOP|Your|Order \S+ is)\b/.test(rest) ? rest : rest.split(/: |(?<=\?) /)[0];
  return { stage, tag: stage ? STAGE_LABEL[stage] : kind, head: head[0]?.toUpperCase() + head.slice(1) };
}

const INK = "#111111", BOXES = ["#9CD9EE", "#F3E33F", "#FFB5D1"];
const FONT = `font-family:Mulish,Arial,Helvetica,sans-serif;color:${INK}`;
const TABLE = `role="presentation" cellpadding="0" cellspacing="0"`;

function steps(current: Stage) {
  const now = STAGES.indexOf(current);
  return `<tr><td style="padding:20px 24px 0"><table ${TABLE} width="100%" style="table-layout:fixed"><tr>${STAGES.map((s, i) => `<td width="20%" valign="top" style="padding:0 ${i === STAGES.length - 1 ? 0 : 5}px 0 0;${FONT};font-size:10px;line-height:1.3;letter-spacing:-.2px;font-weight:${i <= now ? 700 : 400}"><div style="height:8px;border:2px solid ${INK};border-radius:8px;background:${i <= now ? "#FE4587" : "#FFFFFF"};margin-bottom:5px;font-size:0;line-height:0">&nbsp;</div>${STAGE_LABEL[s]}</td>`).join("")}</tr></table></td></tr>`;
}

const line = (i: number) => (i ? "border-top:1px solid #DDDDDD;" : "");

function rowHtml(r: Row, i: number, moneyBox: boolean) {
  const right = moneyBox ? ` align="right"` : "";
  return `<tr><td width="34%" valign="top" style="${line(i)}padding:9px 12px 9px 0;${FONT};color:#4A4A4A;font-size:15px;line-height:1.45${r.label === "Total" ? ";font-weight:700" : ""}">${esc(r.label)}</td><td valign="top"${right} style="${line(i)}padding:9px 0;${FONT};font-size:15px;line-height:1.45;font-weight:700;word-break:break-word">${esc(r.value)}</td></tr>`;
}

/** "- DG 1004, PO 26-27/1, ..." or "1. Stand-Up · 1,000 pouches: ₹5,800": what it is in bold, the rest under it. */
function itemHtml(item: string, i: number) {
  const late = /^- LATE: /.test(item), text = item.replace(/^- (LATE: )?/, "");
  const priced = /^(\d+\. .+?)(?: · ([\d,]+ (?:pouches|pcs)\b.*?))?: (₹[\d,.]+)$/.exec(text);
  const coded = /^((?:Order )?(?:DG \S+?|[A-Z][A-Z0-9-]*\d[A-Z0-9-]*|(?:INV|CN)\S*?)), (.+)$/.exec(text);
  const [bold, rest, price] = priced ? [priced[1], priced[2]?.replace(/^(\S+ \w+), /, "$1, ") ?? "", priced[3]] : coded ? [coded[1], coded[2], ""] : ["", text, ""];
  const cell = `valign="top" style="${line(i)}padding:9px 0;${FONT};font-size:15px;line-height:1.45`;
  return `<tr><td ${cell};word-break:break-word"${price ? "" : ` colspan="2"`}>${late ? `<span style="display:inline-block;background:#FE4587;border-radius:6px;padding:1px 7px;margin-right:6px;font-size:13px;font-weight:700">LATE</span>` : ""}${bold ? `<b>${esc(bold)}</b>` : ""}${bold && rest ? "<br>" : ""}${esc(rest)}</td>${price ? `<td align="right" ${cell};white-space:nowrap">${esc(price)}</td>` : ""}</tr>`;
}

function box(title: string, inner: string, n: number, top: number) {
  return `<table ${TABLE} width="100%" style="border:2px solid ${INK};border-radius:12px;border-collapse:separate;overflow:hidden;margin-top:${top}px">${title ? `<tr><td bgcolor="${BOXES[n % 3]}" style="background:${BOXES[n % 3]};border-bottom:2px solid ${INK};padding:8px 14px;${FONT};font-size:14px;line-height:1.35;font-weight:700">${esc(title)}</td></tr>` : ""}<tr><td style="padding:3px 14px">${inner}</td></tr></table>`;
}

/** The boxes, sentences and buttons under the headline; the emails to customers use them too (customer-emails.ts). */
export function boxesHtml(blocks: EmailBlock[]) {
  let n = 0;
  return blocks.map((b, i) => {
    if (b.kind === "text") return `<p style="margin:${i ? 16 : 0}px 0 0;${FONT};font-size:15px;line-height:1.5;word-break:break-word">${esc(b.text).replace(/\n/g, "<br>").replace(/\b(\d{4} \d{4})\b(?=\. It works)/, `<b style="font-size:22px">$1</b>`)}</p>`;
    if (b.kind === "button") return `<table ${TABLE} style="margin-top:20px"><tr><td bgcolor="#F3E33F" style="background:#F3E33F;border:2px solid ${INK};border-radius:999px"><a href="${esc(b.link)}" style="display:inline-block;padding:12px 24px;${FONT};font-size:15px;font-weight:700;text-decoration:none">${esc(b.label)}</a></td></tr></table>`;
    const color = b.title ? n++ : n;
    if (b.kind === "words") return box(b.title, `<p style="margin:0;padding:9px 0;${FONT};font-size:15px;line-height:1.5;word-break:break-word">${esc(b.text).replace(/\n/g, "<br>")}</p>`, color, i ? 14 : 0);
    const inner = b.kind === "list" ? b.items.map(itemHtml).join("") : b.rows.map((r, j) => rowHtml(r, j, b.rows.filter(x => x.money).length > 1)).join("");
    return box(b.title, `<table ${TABLE} width="100%">${inner}</table>`, color, i ? 14 : 0);
  }).join("");
}

/** `kind`: what the email is about, in a word or two; `logo`: the address of the logo inside the email. */
export function teamEmailHtml(mail: { subject: string; text: string }, kind: string, logo: string, base: string | null) {
  const { stage, tag, head } = headOf(mail.subject, kind), blocks = teamEmailBlocks(teamNamed(mail.text), base);
  // a job that went back is at the stage before the one that is told
  const at = stage && (/is ready for you/.test(head) ? stage : /is not ready yet/.test(head) ? STAGES[STAGES.indexOf(stage) - 1] : null);
  const body = boxesHtml(blocks);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(mail.subject)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF"><table ${TABLE} width="100%"><tr><td align="center" style="padding:20px 12px">
<table ${TABLE} width="100%" style="max-width:600px;border:2px solid ${INK};border-radius:16px;border-collapse:separate;overflow:hidden;background:#FFFFFF">
<tr><td style="padding:16px 24px"><table ${TABLE} width="100%"><tr><td><img src="${logo}" height="40" alt="Pouchwale Mini" style="display:block;height:40px;width:auto;border:0"></td><td align="right" style="${FONT};font-size:13px;font-weight:700">${esc(tag)}</td></tr></table></td></tr>
<tr><td bgcolor="#FE4587" style="background:#FE4587;border-top:2px solid ${INK};border-bottom:2px solid ${INK};padding:20px 24px;font-family:Mada,'Arial Black',Arial,sans-serif;font-weight:900;font-size:25px;line-height:1.1;text-transform:uppercase;color:#FFFFFF;word-break:break-word">${esc(head)}</td></tr>${at ? steps(at) : ""}
<tr><td style="padding:20px 24px 24px">${body}</td></tr>
<tr><td style="border-top:2px solid ${INK};padding:12px 24px;${FONT};color:#4A4A4A;font-size:12px;line-height:1.5">${EMAIL_TEAM}</td></tr>
</table></td></tr></table></body></html>`;
}

const KINDS: Record<TeamEvent, string> = { orders: "Orders", artwork: "Artwork", sampleKit: "Sample kit", payments: "Payments", design: "Design", po: "Production order", production: "Production", dispatch: "Morning list", invoices: "Invoices" };
export const teamEmailKind = (event: string) => KINDS[event as TeamEvent] ?? "Login";
