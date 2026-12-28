import { fillWording } from "./team-emails";

/**
 * The emails a customer gets as their order moves along (Admin → Customer emails): which ones go out and what they say.
 * Shared by the screen (which shows the real email as a preview) and the server (which sends it).
 * The order confirmation and the sample kit email are older and have their own text in Website content.
 */

export const CUSTOMER_EMAIL_KEYS = ["artworkReceived", "artworkChanges", "artworkToApprove", "artworkApproved", "inProduction", "dispatched", "delivered", "cancelled", "paymentRequest", "addressChanged"] as const;
export type CustomerEmailKey = (typeof CUSTOMER_EMAIL_KEYS)[number];
export const isCustomerEmail = (v: unknown): v is CustomerEmailKey => (CUSTOMER_EMAIL_KEYS as readonly unknown[]).includes(v);

export type CustomerWording = { subject: string; headline: string; text: string; /** opens Your orders; empty: no button */ button: string };
export type CustomerEmail = CustomerWording & { on: boolean; /** artwork approved only: goes out with the approval PDF */ pdf?: boolean };

type Detail = { label: string; sample: string };
const COMMON: Record<string, Detail> = {
  name: { label: "Customer name", sample: "Test Customer" },
  order: { label: "Order number", sample: "PWM-123456" },
  items: { label: "What was ordered", sample: "1. Stand-Up · Medium · Matte · 1,000 pouches" },
  total: { label: "Order total", sample: "₹6,844" },
  address: { label: "Delivery address", sample: "12 Sample Road, Ahmedabad 380001" },
  link: { label: "Link to Your orders", sample: "https://example.com/account" },
};
const NOTE = (label: string, sample: string) => ({ note: { label, sample } });

type Kind = {
  label: string; when: string; details: Record<string, Detail>; wording: CustomerWording;
  /** ticked until the admin says otherwise */
  on: boolean;
  /** the band behind the headline (a brand colour that ink text reads well on) */
  color: string;
  /** how many of the four order steps are done; null: no steps shown */
  step: number | null;
};

const YELLOW = "#F3E33F", BLUE = "#9CD9EE", PINK = "#FFB5D1", ORANGE = "#FFB59A";

export const CUSTOMER_EMAILS: Record<CustomerEmailKey, Kind> = {
  artworkReceived: {
    label: "Artwork received", when: "When the customer has sent all the artwork.", on: false, color: BLUE, step: 1, details: COMMON,
    wording: {
      subject: "We have your artwork for order {order}", headline: "We have your artwork", button: "See your order",
      text: "Hello {name},\n\nThank you, we have received the artwork for your order {order}. Our team is checking it now.\n\nNext we prepare the print design and send it to you to approve. We will tell you if anything needs to change.",
    },
  },
  artworkChanges: {
    label: "Artwork needs changes", when: "When your team asks for a new file.", on: true, color: YELLOW, step: 1,
    details: { ...NOTE("What to change", "Please send the back side in CMYK."), ...COMMON },
    wording: {
      subject: "Your artwork needs a small change: order {order}", headline: "Your artwork needs a change", button: "Send new artwork",
      text: "Hello {name},\n\nWe checked the artwork for your order {order}. Please change this and send it again:\n\n{note}\n\nPress the button below, sign in with your mobile number and upload the new file. We start printing once you have approved the print design.",
    },
  },
  artworkToApprove: {
    label: "Design ready to approve", when: "When your designer has sent the print design of every variant.", on: true, color: PINK, step: 1, details: COMMON,
    wording: {
      subject: "Please approve your print design: order {order}", headline: "Your print design is ready", button: "See and approve",
      text: "Hello {name},\n\nThe print design for your order {order} is ready.\n\nPress the button below and sign in with your mobile number. Check every word, number, colour and barcode. Then type APPROVE in the box to approve it, or write what to change.\n\nWe start printing only after you approve.",
    },
  },
  artworkApproved: {
    label: "Artwork approved", when: "When the customer has approved every variant.", on: true, color: YELLOW, step: 2,
    details: { dispatchBy: { label: "Dispatch date", sample: "Tue, 5 Jan" }, ...COMMON },
    wording: {
      subject: "Artwork approved: order {order}", headline: "Your artwork is approved", button: "Track your order",
      text: "Hello {name},\n\nGood news, the artwork for your order {order} is approved and your pouches are next in line for printing.\n\nDispatch by: {dispatchBy}\n\nYou don't need to do anything now. Use the button below to follow your order.",
    },
  },
  inProduction: {
    label: "In production", when: "When the first stage of production is done.", on: true, color: ORANGE, step: 3,
    details: { dispatchBy: { label: "Dispatch date", sample: "Tue, 5 Jan" }, ...COMMON },
    wording: {
      subject: "Your pouches are being made: order {order}", headline: "Your pouches are being made", button: "Track your order",
      text: "Hello {name},\n\nYour order {order} is now in production.\n\nDispatch by: {dispatchBy}",
    },
  },
  dispatched: {
    label: "Dispatched", when: "When every variant is marked done in Dispatch, and again when you add a missing AWB number.", on: true, color: BLUE, step: 4,
    details: { courier: { label: "Courier", sample: "Delhivery" }, awb: { label: "Tracking (AWB) number", sample: "1234567890" }, ...COMMON },
    wording: {
      subject: "Your order {order} is on its way", headline: "Your pouches are on the way", button: "See your order",
      text: "Hello {name},\n\nYour order {order} has been dispatched.\n\nCourier: {courier}\nTracking (AWB) number: {awb}\nGoing to: {address}\n\nYou can follow the parcel on the courier's website with the tracking number.",
    },
  },
  delivered: {
    label: "Delivered", when: "When you set the order to Delivered.", on: false, color: YELLOW, step: 4, details: COMMON,
    wording: {
      subject: "Your order {order} is delivered", headline: "Your pouches have arrived", button: "Order again",
      text: "Hello {name},\n\nYour order {order} is marked as delivered. Thank you for choosing us.\n\nIf the parcel has not reached you or anything is not right, just reply to this email.",
    },
  },
  cancelled: {
    label: "Order cancelled", when: "When your team cancels the order. The customer reads the reason you type.", on: true, color: PINK, step: null,
    details: { ...NOTE("Reason", "Cancelled as you asked on the phone."), ...COMMON },
    wording: {
      subject: "Your order {order} is cancelled", headline: "Your order is cancelled", button: "See your order",
      text: "Hello {name},\n\nYour order {order} has been cancelled.\n\nReason: {note}\n\nIf you have a question about this, just reply to this email.",
    },
  },
  paymentRequest: {
    label: "Extra payment", when: "When your team asks the customer to pay an extra amount.", on: true, color: PINK, step: null,
    details: { amount: { label: "Amount to pay", sample: "₹1,160" }, reason: { label: "What it is for", sample: "200 extra pouches" }, ...COMMON },
    wording: {
      subject: "Payment of {amount} for order {order}", headline: "A payment is due", button: "Pay now",
      text: "Hello {name},\n\nThere is an extra payment on your order {order}.\n\nAmount: {amount}\nFor: {reason}\n\nPress the button below, sign in with your mobile number and pay safely online.",
    },
  },
  addressChanged: {
    label: "Delivery address changed", when: "When the customer changes the address in Your orders, or your team changes it on the order.", on: true, color: BLUE, step: null,
    details: { oldAddress: { label: "Old address", sample: "4 Old Market, Surat 395003" }, ...COMMON },
    wording: {
      subject: "New delivery address for order {order}", headline: "Your delivery address is changed", button: "See your order",
      text: "Hello {name},\n\nThe delivery address of your order {order} has been changed.\n\nNew address: {address}\nOld address: {oldAddress}\n\nIf you did not ask for this change or the address is not right, reply to this email straight away.",
    },
  },
};

export const customerSamples = (k: CustomerEmailKey) => Object.fromEntries(Object.entries(CUSTOMER_EMAILS[k].details).map(([d, v]) => [d, v.sample]));

/** What is wrong with a wording, or null. */
export function customerWordingProblem(k: CustomerEmailKey, w: CustomerWording): string | null {
  if (!w.subject.trim()) return "Write the subject.";
  if (!w.headline.trim()) return "Write the headline.";
  if (!w.text.trim()) return "Write the email.";
  const unknown = [...`${w.subject}\n${w.headline}\n${w.text}\n${w.button}`.matchAll(/\{(\w+)\}/g)].map(m => m[1]).find(d => !Object.hasOwn(CUSTOMER_EMAILS[k].details, d));
  return unknown ? `{${unknown}} is not a detail you can use here. Pick one from the buttons.` : null;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type EmailFrame = {
  /** where the logo comes from: "cid:logo" in a sent email, a file on this site in the preview */
  logo: string;
  /** opened by the button */
  link: string;
  /** the four order steps, as named in Website content → Order tracking; empty: none shown */
  steps: string[];
  company: string;
};

/** The finished email: the subject, the same words as plain text, and the designed version (tables and inline styles, as mail apps need). */
export function renderCustomerEmail(k: CustomerEmailKey, w: CustomerWording, values: Record<string, string>, f: EmailFrame) {
  const kind = CUSTOMER_EMAILS[k];
  const line = (s: string) => fillWording({ subject: s, text: "" }, values).subject;
  const subject = line(w.subject), headline = line(w.headline), button = line(w.button);
  const body = fillWording({ subject: "", text: w.text }, values).text.replace(/\n{3,}/g, "\n\n");
  const text = [body, button && `${button}: ${f.link}`, `Order ${values.order}\n${values.items}\nTotal: ${values.total}`, f.company].filter(Boolean).join("\n\n");

  const font = "font-family:Mulish,Arial,Helvetica,sans-serif;color:#111111";
  const link = escapeHtml(f.link);
  const words = escapeHtml(body).replaceAll(link, `<a href="${link}" style="color:#111111;font-weight:800">${link}</a>`).replace(/\n/g, "<br>");
  const steps = kind.step === null || !f.steps.length ? "" : `
<tr><td style="padding:20px 24px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${f.steps.map((s, i) => {
    const done = i < kind.step!;
    return `<td width="${Math.floor(100 / f.steps.length)}%" valign="top" style="padding:0 3px;${font};font-size:12px;line-height:1.3;font-weight:${done ? 800 : 500}"><div style="height:10px;border:2px solid #111111;border-radius:8px;background:${done ? "#FE4587" : "#FFFFFF"};margin-bottom:6px;font-size:0;line-height:0">&nbsp;</div>${done ? "&#10003; " : ""}${escapeHtml(s)}</td>`;
  }).join("")}</tr></table></td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;border:2px solid #111111;border-radius:16px;border-collapse:separate;overflow:hidden;background:#FFFFFF">
<tr><td style="padding:18px 24px"><img src="${f.logo}" height="40" alt="Pouchwale Mini" style="display:block;height:40px;width:auto;border:0"></td></tr>
<tr><td bgcolor="${kind.color}" style="background:${kind.color};border-top:2px solid #111111;border-bottom:2px solid #111111;padding:26px 24px;font-family:Mada,'Arial Black',Arial,sans-serif;font-weight:900;font-size:32px;line-height:1.05;text-transform:uppercase;color:#111111">${escapeHtml(headline)}</td></tr>${steps}
<tr><td style="padding:24px 24px 4px;${font};font-size:16px;line-height:1.5;word-break:break-word">${words}</td></tr>${button ? `
<tr><td style="padding:20px 24px 4px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#F3E33F" style="background:#F3E33F;border:2px solid #111111;border-radius:999px"><a href="${link}" style="display:inline-block;padding:13px 26px;${font};font-size:15px;font-weight:800;text-decoration:none">${escapeHtml(button)}</a></td></tr></table></td></tr>` : ""}
<tr><td style="padding:22px 24px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid #111111;border-radius:12px;border-collapse:separate"><tr><td style="padding:14px 16px;${font};font-size:14px;line-height:1.5"><b>Order ${escapeHtml(values.order)}</b><br>${escapeHtml(values.items).replace(/\n/g, "<br>")}<br><b>Total ${escapeHtml(values.total)}</b></td></tr></table></td></tr>
<tr><td style="border-top:2px solid #111111;padding:14px 24px;${font};font-size:13px;line-height:1.5">${escapeHtml(f.company)}<br>Questions? Just reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
