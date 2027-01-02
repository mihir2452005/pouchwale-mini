import { headlineOf, type Picture } from "./email-picture";
import { boxesHtml, emailRow, EMAIL_ITEM, type EmailBlock } from "./team-email-html";
import { EMAIL_TEAM, fillWording, teamNamed } from "./team-emails";

/**
 * The emails a customer gets (Admin → Customer emails): which ones go out, what they say and the moving picture on top.
 * Shared by the screen (which shows the real email as a preview) and the server (which sends it).
 */

/** The order updates: sent as an order moves along. */
export const CUSTOMER_EMAIL_KEYS = ["paymentFailed", "artworkReminder", "artworkReceived", "artworkChanges", "artworkToApprove", "designerMessage", "approvalReminder", "artworkApproved", "inProduction", "dispatched", "delivered", "cancelled", "paymentRequest", "paymentReceived", "refunded", "addressChanged", "invoice", "creditNote", "kitSent"] as const;
export type CustomerEmailKey = (typeof CUSTOMER_EMAIL_KEYS)[number];
export const isCustomerEmail = (v: unknown): v is CustomerEmailKey => (CUSTOMER_EMAIL_KEYS as readonly unknown[]).includes(v);

/** All of them, with the two first answers: to an order and to a sample kit request (sent from their own places). */
export const EMAIL_KEYS = ["orderConfirmed", ...CUSTOMER_EMAIL_KEYS.slice(0, -1) as Exclude<CustomerEmailKey, "kitSent">[], "kitRequested", "kitSent"] as const;
export type EmailKey = (typeof EMAIL_KEYS)[number];

export const EMAIL_GROUPS = { pay: "Order and payment", art: "Artwork and design", make: "Making and delivery", other: "Only when it happens", gst: "GST papers", kit: "Sample kit" } as const;

export type CustomerWording = { subject: string; picture: Picture; text: string; /** opens Your orders; empty: no button */ button: string };
export type CustomerEmail = CustomerWording & { on: boolean; /** artwork approved only: goes out with the approval PDF */ pdf?: boolean };

type Detail = { label: string; sample: string };
const COMMON: Record<string, Detail> = {
  name: { label: "Customer name", sample: "Test Customer" },
  order: { label: "Order number", sample: "ORD-0123" },
  items: { label: "What was ordered", sample: "1. Stand-Up · Medium · Matte · 1,000 pouches: ₹6,844" },
  total: { label: "Order total", sample: "₹6,844" },
  address: { label: "Delivery address", sample: "12 Sample Road, Ahmedabad 380001" },
  link: { label: "Link to Your orders", sample: "https://example.com/account" },
};
const NOTE = (label: string, sample: string) => ({ note: { label, sample } });

type Kind = {
  group: keyof typeof EMAIL_GROUPS;
  label: string; when: string; details: Record<string, Detail>; wording: CustomerWording;
  /** ticked until the admin says otherwise */
  on: boolean;
  /** about a sample kit request, not an order: its box shows the request, without a total */
  kit?: boolean;
  /** how many of the four order steps are done; null: no steps shown */
  step: number | null;
};

const picture = (line1: string, line2: string, badge: string, pouch: Picture["pouch"], back: Picture["back"], text: Picture["text"], tag: Picture["tag"]): Picture =>
  ({ line1, line2, badge, text, tag, speed: "normal", pouch, back });

export const CUSTOMER_EMAILS: Record<EmailKey, Kind> = {
  orderConfirmed: {
    group: "pay", label: "Order confirmed", when: "When the order is paid, with the order PDF. Once per order.", on: true, step: 1,
    details: {
      ...COMMON, items: { label: "What was ordered, with prices", sample: "1. Stand-Up · Medium · Matte · 1,000 pouches: ₹5,800" },
      sums: { label: "Price, GST and shipping", sample: "Subtotal ₹5,800 + GST ₹1,044 + shipping ₹0 = ₹6,844" }, payment: { label: "Paid or not", sample: "Paid online" },
      days: { label: "Dispatch days", sample: "12" }, pdf: { label: "Line about the PDF", sample: "Your order confirmation is attached as a PDF." },
    },
    wording: {
      subject: "Your order {order} is confirmed", button: "Send your artwork",
      picture: picture("Sealed. Paid.", "Confirmed.", "Paid", "#F3E33F", "#149EDA", "slide", "pop"),
      text: "Hello {name},\n\nThank you for your order with Pouchwale Mini. Your order is confirmed.\n\nYour order {order}:\n{items}\n\nPayment:\n{sums}\nPayment: {payment}\n\nDeliver to:\n{address}\n\nWhat happens next:\nSend us your artwork. Our team checks it, and your pouches are dispatched within {days} working days of the artwork being approved.\n\n{pdf}",
    },
  },
  paymentFailed: {
    group: "pay", label: "Payment failed", when: "15 minutes after an order’s payment failed, if the customer has not ordered again.", on: true, step: null, details: COMMON,
    wording: {
      subject: "Your payment did not go through: order {order}", button: "Try again",
      picture: picture("Payment did", "not go through", "Not paid", "#FFFFFF", "#FE4587", "slide", "shake"),
      text: "Hello {name},\n\nThe payment of {total} for your order {order} did not go through, so the order is not placed yet.\n\nWhat to do now:\nYour pouches are still in the cart on the phone or computer you ordered from. Open the shop there and pay again.\n\nIf the money has left your account:\nPlease don't pay again.",
    },
  },
  artworkReminder: {
    group: "art", label: "Artwork reminder", when: "When we have waited 2 days for the customer’s artwork, and once more 3 days later. Working days, 10 am to 6 pm.", on: true, step: 1,
    details: { ...NOTE("What to check (only when you asked for a new file)", "Please send the artwork in CMYK."), ...COMMON },
    wording: {
      subject: "We are waiting for your artwork: order {order}", button: "Send artwork",
      picture: picture("Please send", "your artwork", "Waiting", "#F3E33F", "#FF561D", "slide", "shake"),
      text: "Hello {name},\n\nWe can't start your order {order} yet, because we don't have all of its artwork.\n\nWhat to check:\n{note}\n\nWhat to do now:\nPress the button, sign in with your mobile number and upload the file for each design.",
    },
  },
  artworkReceived: {
    group: "art", label: "Artwork received", when: "When the customer has sent all the artwork.", on: true, step: 1, details: COMMON,
    wording: {
      subject: "We have your artwork for order {order}", button: "See your order",
      picture: picture("We have", "your artwork", "Received", "#9CD9EE", "#F3E33F", "pop", "stamp"),
      text: "Hello {name},\n\nThank you, we have received the artwork for your order {order}. Our team is checking it now.\n\nWhat happens next:\nWe prepare the print design and send it to you to approve. We will tell you if anything needs to change.",
    },
  },
  artworkChanges: {
    group: "art", label: "Artwork needs changes", when: "When your team asks for a new file.", on: true, step: 1,
    details: { ...NOTE("What to change", "Please send the artwork in CMYK."), ...COMMON },
    wording: {
      subject: "Your artwork needs a small change: order {order}", button: "Send new artwork",
      picture: picture("Your artwork", "needs a change", "Please check", "#F3E33F", "#FE4587", "slide", "shake"),
      text: "Hello {name},\n\nWe checked the artwork for your order {order}. Something needs to change.\n\nPlease change this:\n{note}\n\nWhat to do now:\nPress the button, sign in with your mobile number and upload the new file. We start printing once you have approved the print design.",
    },
  },
  artworkToApprove: {
    group: "art", label: "Design ready to approve", when: "When your designer has sent the print design of every variant.", on: true, step: 1, details: COMMON,
    wording: {
      subject: "Please approve your print design: order {order}", button: "See and approve",
      picture: picture("Your print", "design is ready", "Ready", "#FFFFFF", "#FE4587", "pop", "pop"),
      text: "Hello {name},\n\nThe print design for your order {order} is ready.\n\nWhat to do now:\nPress the button and sign in with your mobile number. Check every word, number, colour and barcode. Then type APPROVE in the box to approve it, or write what to change.\n\nWe start printing only after you approve.",
    },
  },
  designerMessage: {
    group: "art", label: "Message from the designer", when: "When a message your team wrote in the order’s chat is still unread after about 5 minutes.", on: true, step: 1,
    details: { designer: { label: "Who wrote", sample: "Asha" }, message: { label: "The message", sample: "Should the barcode go on the back?" }, ...COMMON },
    wording: {
      subject: "{designer} wrote to you about order {order}", button: "Read and answer",
      picture: picture("You have a", "new message", "New", "#9CD9EE", "#F3E33F", "type", "pop"),
      text: "Hello {name},\n\n{designer}, who is working on the design for your order {order}, wrote to you.\n\nMessage:\n{message}\n\nPress the button and sign in with your mobile number to answer.",
    },
  },
  approvalReminder: {
    group: "art", label: "Approval reminder", when: "When a print design has waited 2 days for the customer’s answer, and once more 3 days later. Working days, 10 am to 6 pm.", on: true, step: 1, details: COMMON,
    wording: {
      subject: "Your print design is waiting for you: order {order}", button: "See and approve",
      picture: picture("Please check", "your design", "Waiting", "#FFFFFF", "#FE4587", "slide", "shake"),
      text: "Hello {name},\n\nThe print design for your order {order} is still waiting for your answer. We start printing only after you approve it.\n\nWhat to do now:\nPress the button, sign in with your mobile number and check the design. Then approve it, or write what to change.",
    },
  },
  artworkApproved: {
    group: "art", label: "Artwork approved", when: "When the customer has approved every variant.", on: true, step: 2,
    details: { dispatchBy: { label: "Dispatch date", sample: "Tue, 5 Jan" }, ...COMMON },
    wording: {
      subject: "Artwork approved: order {order}", button: "Track your order",
      picture: picture("Your artwork", "is approved", "Approved", "#F3E33F", "#149EDA", "pop", "stamp"),
      text: "Hello {name},\n\nGood news, the artwork for your order {order} is approved and your pouches are next in line for printing.\n\nDispatch:\nDispatch by: {dispatchBy}\n\nYou don't need to do anything now.",
    },
  },
  inProduction: {
    group: "make", label: "In production", when: "When the first stage of production is done.", on: true, step: 3,
    details: { dispatchBy: { label: "Dispatch date", sample: "Tue, 5 Jan" }, ...COMMON },
    wording: {
      subject: "Your pouches are being made: order {order}", button: "Track your order",
      picture: picture("Your pouches", "are being made", "In production", "#F3E33F", "#FF561D", "slide", "pop"),
      text: "Hello {name},\n\nYour order {order} is now in production.\n\nDispatch:\nDispatch by: {dispatchBy}",
    },
  },
  dispatched: {
    group: "make", label: "Dispatched", when: "When every variant is marked done in Dispatch, and again when an AWB number is added or corrected.", on: true, step: 4,
    details: { courier: { label: "Courier", sample: "Delhivery" }, awb: { label: "Tracking (AWB) number", sample: "1234567890" }, ...COMMON },
    wording: {
      subject: "Your order {order} is on its way", button: "See your order",
      picture: picture("Your pouches", "are on the way", "Dispatched", "#9CD9EE", "#F3E33F", "slide", "stamp"),
      text: "Hello {name},\n\nYour order {order} has been dispatched.\n\nParcel:\nCourier: {courier}\nTracking (AWB) number: {awb}\nGoing to: {address}\n\nYou can follow the parcel on the courier's website with the tracking number.",
    },
  },
  delivered: {
    group: "make", label: "Delivered", when: "When you set the order to Delivered.", on: true, step: 4, details: COMMON,
    wording: {
      subject: "Your order {order} is delivered", button: "Order again",
      picture: picture("Your pouches", "have arrived", "Delivered", "#F3E33F", "#FE4587", "pop", "stamp"),
      text: "Hello {name},\n\nYour order {order} is marked as delivered. Thank you for choosing us.",
    },
  },
  cancelled: {
    group: "other", label: "Order cancelled", when: "When your team cancels the order. The customer reads the reason you type.", on: true, step: null,
    details: { ...NOTE("Reason", "Cancelled as you asked on the phone."), ...COMMON },
    wording: {
      subject: "Your order {order} is cancelled", button: "See your order",
      picture: picture("Your order", "is cancelled", "Cancelled", "#FFFFFF", "#FE4587", "slide", "stamp"),
      text: "Hello {name},\n\nYour order {order} has been cancelled.\n\nReason:\n{note}",
    },
  },
  paymentRequest: {
    group: "other", label: "Extra payment", when: "When your team asks the customer to pay an extra amount.", on: true, step: null,
    details: { amount: { label: "Amount to pay", sample: "₹1,160" }, reason: { label: "What it is for", sample: "200 extra pouches" }, ...COMMON },
    wording: {
      subject: "Payment of {amount} for order {order}", button: "Pay now",
      picture: picture("A payment", "is due", "To pay", "#FFFFFF", "#FE4587", "slide", "shake"),
      text: "Hello {name},\n\nThere is an extra payment on your order {order}.\n\nExtra payment:\nAmount: {amount}\nFor: {reason}\n\nPress the button, sign in with your mobile number and pay safely online.",
    },
  },
  paymentReceived: {
    group: "other", label: "Extra payment received", when: "When the customer has paid an extra amount your team asked for.", on: true, step: null,
    details: { amount: { label: "Amount paid", sample: "₹1,160" }, reason: { label: "What it was for", sample: "200 extra pouches" }, ...COMMON },
    wording: {
      subject: "We received your payment of {amount}: order {order}", button: "See your order",
      picture: picture("Payment", "received", "Paid", "#9CD9EE", "#F3E33F", "pop", "stamp"),
      text: "Hello {name},\n\nThank you, we have received your extra payment for order {order}.\n\nExtra payment:\nAmount: {amount}\nFor: {reason}\n\nYou don't need to do anything now.",
    },
  },
  refunded: {
    group: "other", label: "Refund sent", when: "When Razorpay says a refund went through. Needs the event refund.processed in the Razorpay webhook.", on: true, step: null,
    details: { amount: { label: "Amount refunded", sample: "₹6,844" }, ...COMMON },
    wording: {
      subject: "Refund of {amount} for order {order}", button: "",
      picture: picture("Your refund", "is on its way", "Refund sent", "#9CD9EE", "#F3E33F", "slide", "pop"),
      text: "Hello {name},\n\nWe have sent you a refund for your order {order}.\n\nRefund:\nAmount: {amount}\nGoes back to: The card, bank account or UPI you paid with\nUsually takes: 5 to 7 working days",
    },
  },
  addressChanged: {
    group: "other", label: "Delivery address changed", when: "When the customer changes the address in Your orders, or your team changes it on the order.", on: true, step: null,
    details: { oldAddress: { label: "Old address", sample: "4 Old Market, Surat 395003" }, ...COMMON },
    wording: {
      subject: "New delivery address for order {order}", button: "See your order",
      picture: picture("Your delivery", "address is changed", "Updated", "#9CD9EE", "#F3E33F", "slide", "pop"),
      text: "Hello {name},\n\nThe delivery address of your order {order} has been changed.\n\nDelivery address:\nNew address: {address}\nOld address: {oldAddress}",
    },
  },
  invoice: {
    group: "gst", label: "GST invoice", when: "When the accountant approves the invoice. The invoice goes with it as a PDF.", on: true, step: null,
    details: { number: { label: "Invoice number", sample: "INV/26-27/0001" }, amount: { label: "Invoice total", sample: "₹6,844.00" }, ...COMMON },
    wording: {
      subject: "Invoice {number} for order {order}", button: "See your order",
      picture: picture("Your", "GST invoice", "Invoice", "#F3E33F", "#149EDA", "slide", "pop"),
      text: "Hello {name},\n\nYour GST invoice for order {order} is attached to this email.\n\nInvoice:\nInvoice number: {number}\nAmount: {amount}\n\nYou can also download it in Your orders.",
    },
  },
  creditNote: {
    group: "gst", label: "Credit note", when: "When the accountant makes a credit note against an invoice. It goes with the email as a PDF.", on: true, step: null,
    details: { number: { label: "Credit note number", sample: "CN/26-27/0001" }, amount: { label: "Amount credited", sample: "₹1,160.00" }, invoice: { label: "Invoice it corrects", sample: "INV/26-27/0001" }, reason: { label: "Reason", sample: "200 pouches less were delivered" }, ...COMMON },
    wording: {
      subject: "Credit note {number} for order {order}", button: "",
      picture: picture("Your", "credit note", "Credit note", "#9CD9EE", "#F3E33F", "slide", "pop"),
      text: "Hello {name},\n\nWe have made a credit note for your order {order}. It is attached to this email.\n\nCredit note:\nCredit note number: {number}\nAgainst invoice: {invoice}\nAmount: {amount}\nReason: {reason}",
    },
  },
  kitRequested: {
    group: "kit", label: "Sample kit request received", when: "When someone asks for a free sample kit, with the kit PDF.", on: true, step: null, kit: true,
    details: {
      name: COMMON.name, ref: { label: "Request number", sample: "DG-KIT-0001" }, address: COMMON.address, shipping: { label: "Shipping", sample: "₹199, paid online" },
      phone: { label: "Mobile", sample: "98000 00000" }, product: { label: "What they pack", sample: "Coffee beans" }, pdf: { label: "Line about the PDF", sample: "Your kit details are attached as a PDF." },
    },
    wording: {
      subject: "We've received your sample kit request", button: "",
      picture: picture("Your sample kit", "request is in", "Received", "#F3E33F", "#149EDA", "pop", "stamp"),
      text: "Hello {name},\n\nThank you for asking for a free sample kit from Pouchwale Mini. We've received your request.\n\nYour request:\nReference: {ref}\nKit: Free\nShipping: {shipping}\n\nDeliver to:\n{address}\n\nWhat happens next:\nWe pack your kit and send it to this address.\n\n{pdf}",
    },
  },
  kitSent: {
    group: "kit", label: "Sample kit sent", when: "When your team sets a sample kit to Sent, and again when its courier or tracking number is corrected.", on: true, step: null, kit: true,
    details: {
      courier: { label: "Courier", sample: "Delhivery" }, awb: { label: "Tracking number", sample: "1234567890" },
      name: COMMON.name, ref: { label: "Request number", sample: "DG-KIT-0001" }, items: { label: "What was sent", sample: "Free sample kit" }, address: COMMON.address,
    },
    wording: {
      subject: "Your sample kit {ref} is on its way", button: "",
      picture: picture("Your sample kit", "is on the way", "On the way", "#9CD9EE", "#F3E33F", "slide", "stamp"),
      text: "Hello {name},\n\nWe have posted your free sample kit.\n\nParcel:\nCourier: {courier}\nTracking number: {awb}\nGoing to: {address}\n\nWhen it arrives:\nFeel the materials and check the sizes with your product.",
    },
  },
};

export const customerSamples = (k: EmailKey) => Object.fromEntries(Object.entries(CUSTOMER_EMAILS[k].details).map(([d, v]) => [d, v.sample]));

const DETAIL = /\{(\w+)\}/g;

/** What is wrong with a wording, or null. */
export function customerWordingProblem(k: EmailKey, w: CustomerWording): string | null {
  if (!w.subject.trim()) return "Write the subject.";
  if (!headlineOf(w.picture)) return "Write the headline of the moving picture.";
  if (!w.text.trim()) return "Write the email.";
  // the picture is drawn once for everybody
  if (/\{\w+\}/.test(`${headlineOf(w.picture)}${w.picture.badge}`)) return "The moving picture is the same for every customer, so it can't hold a detail like {name}. Use it in the email instead.";
  const unknown = [...`${w.subject}\n${w.text}\n${w.button}`.matchAll(DETAIL)].map(m => m[1]).find(d => !Object.hasOwn(CUSTOMER_EMAILS[k].details, d));
  return unknown ? `{${unknown}} is not a detail you can use here. Pick one from the buttons.` : null;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type EmailFrame = {
  /** where the moving picture comes from: "cid:picture" in a sent email, a drawing in the preview; null: its headline as words */
  picture: string | null;
  /** opened by the button */
  link: string;
  /** the four order steps, as named in Website content → Order tracking; empty: none shown */
  steps: string[];
};

/** Lines made by the shop, which are laid out; what a person typed for this order stays as it was typed. */
const LAID_OUT = new Set(["items", "sums"]);

/**
 * One paragraph of the wording as boxes: a first line that ends in ":" is the name of a box, "Name: value" lines
 * become rows and "1. ..." lines a list. Everything stays in the order it was written.
 */
function paragraph(template: string, values: Record<string, string>): { text: string; blocks: EmailBlock[] } {
  const parts: { line: string; typed: boolean }[] = [];
  const lines = template.split("\n").map(l => l.trim()).filter(Boolean);
  for (const l of lines) {
    const filled = fillWording({ subject: "", text: l }, values).text, alone = /^\{(\w+)\}$/.exec(l);
    if (filled.trim()) for (const line of filled.split("\n")) parts.push({ line: line.trim(), typed: !!alone && !LAID_OUT.has(alone[1]) });
  }
  const titled = lines.length > 1 && !!parts[0]?.line.endsWith(":") && !parts[0].typed;
  // the name of a box with nothing to put in it
  if (!parts.length || (titled && parts.length === 1)) return { text: "", blocks: [] };
  const blocks: EmailBlock[] = [], text = parts.map(p => p.line).join("\n");
  let title = titled ? parts.shift()!.line.slice(0, -1) : "";
  for (const { line, typed } of parts) {
    const last = blocks.at(-1), rows = !typed && (titled || parts.length > 1) && emailRow(line);
    if (!typed && EMAIL_ITEM.test(line)) { if (last?.kind === "list") last.items.push(line); else blocks.push({ kind: "list", title, items: [line] }); }
    else if (rows) { if (last?.kind === "rows") last.rows.push(...rows); else blocks.push({ kind: "rows", title, rows }); }
    else if (last?.kind === "words" || last?.kind === "text") last.text += `\n${line}`;
    else blocks.push(title ? { kind: "words", title, text: line } : { kind: "text", text: line });
    title = "";
  }
  return { text, blocks };
}

/** The finished email: the subject, the same words as plain text, and the designed version (tables and inline styles, as mail apps need). */
export function renderCustomerEmail(k: EmailKey, w: CustomerWording, given: Record<string, string>, f: EmailFrame) {
  const kind = CUSTOMER_EMAILS[k];
  // an empty line in what someone typed would cut it in two
  const values: Record<string, string> = Object.fromEntries(Object.entries(given).map(([d, v]) => [d, v.replace(/\r/g, "").replace(/\n\s*\n/g, "\n")]));
  const line = (s: string) => fillWording({ subject: s, text: "" }, values).subject;
  const subject = line(w.subject), button = line(w.button), headline = headlineOf(w.picture);
  // our name is under every email already
  const parts = teamNamed(w.text.replace(/\r/g, "")).split("\n").filter(l => l.trim() !== EMAIL_TEAM).join("\n").split(/\n\s*\n/).map(p => paragraph(p, values)).filter(p => p.blocks.length);
  // the order or request it is about, unless the wording shows it itself
  const shown = [...w.text.matchAll(DETAIL)].some(([, d]) => d === "items" || (kind.kit && d === "ref"));
  if (!shown) parts.push(paragraph(`${kind.kit ? "Your request {ref}" : "Your order {order}"}:\n{items}${kind.kit || values.items.endsWith(`: ${values.total}`) ? "" : "\nTotal: {total}"}`, values));
  const text = [...parts.map(p => p.text), button && `${button}: ${f.link}`, EMAIL_TEAM].filter(Boolean).join("\n\n");

  const font = "font-family:Mulish,Arial,Helvetica,sans-serif;color:#111111", link = escapeHtml(f.link);
  const steps = kind.step === null || !f.steps.length ? "" : `
<tr><td style="padding:20px 24px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${f.steps.map((s, i) => {
    const done = i < kind.step!;
    return `<td width="${Math.floor(100 / f.steps.length)}%" valign="top" style="padding:0 3px;${font};font-size:12px;line-height:1.3;font-weight:${done ? 800 : 500}"><div style="height:10px;border:2px solid #111111;border-radius:8px;background:${done ? "#FE4587" : "#FFFFFF"};margin-bottom:6px;font-size:0;line-height:0">&nbsp;</div>${done ? "&#10003; " : ""}${escapeHtml(s)}</td>`;
  }).join("")}</tr></table></td></tr>`;
  const top = f.picture
    ? `<tr><td style="border-bottom:2px solid #111111;font-size:0;line-height:0"><img src="${f.picture}" width="600" alt="${escapeHtml(headline)}" style="display:block;width:100%;height:auto;border:0;${font};font-size:28px;line-height:1.2;font-weight:800"></td></tr>`
    : `<tr><td bgcolor="${w.picture.pouch}" style="background:${w.picture.pouch};border-bottom:2px solid #111111;padding:26px 24px;font-family:Mada,'Arial Black',Arial,sans-serif;font-weight:900;font-size:32px;line-height:1.05;text-transform:uppercase;color:#111111">${escapeHtml(headline)}</td></tr>`;
  const body = boxesHtml([...parts.flatMap(p => p.blocks), ...(button ? [{ kind: "button" as const, label: button, link: f.link }] : [])])
    // our link written in the text
    .replace(/(?<!href=")https?:\/\/[^\s<"]*[^\s<".,;]/g, u => (u === link ? `<a href="${link}" style="color:#111111;font-weight:800">${link}</a>` : u));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border:2px solid #111111;border-radius:16px;border-collapse:separate;overflow:hidden;background:#FFFFFF">
${top}${steps}
<tr><td style="padding:20px 24px 24px">${body}</td></tr>
<tr><td style="border-top:2px solid #111111;padding:14px 24px;${font};font-size:13px;line-height:1.5"><b>${EMAIL_TEAM}</b></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
