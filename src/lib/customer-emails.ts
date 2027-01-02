import { EMAIL_TEAM, fillWording, teamNamed } from "./team-emails";

/**
 * The emails a customer gets as their order moves along (Admin → Customer emails): which ones go out and what they say.
 * Shared by the screen (which shows the real email as a preview) and the server (which sends it).
 * The order confirmation and the sample kit email are older and have their own text in Website content.
 */

export const CUSTOMER_EMAIL_KEYS = ["paymentFailed", "artworkReminder", "artworkReceived", "artworkChanges", "artworkToApprove", "designerMessage", "approvalReminder", "artworkApproved", "inProduction", "dispatched", "delivered", "cancelled", "paymentRequest", "paymentReceived", "refunded", "addressChanged", "invoice", "creditNote", "kitSent"] as const;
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
  /** about a sample kit request, not an order: its box shows the request, without a total */
  kit?: boolean;
  /** how many of the four order steps are done; null: no steps shown */
  step: number | null;
};

const YELLOW = "#F3E33F", BLUE = "#9CD9EE", PINK = "#FFB5D1", ORANGE = "#FFB59A";

export const CUSTOMER_EMAILS: Record<CustomerEmailKey, Kind> = {
  paymentFailed: {
    label: "Payment failed", when: "15 minutes after an order’s payment failed, if the customer has not ordered again.", on: true, color: PINK, step: null, details: COMMON,
    wording: {
      subject: "Your payment did not go through: order {order}", headline: "Your payment did not go through", button: "Try again",
      text: "Hello {name},\n\nThe payment of {total} for your order {order} did not go through, so the order is not placed yet.\n\nYour pouches are still in the cart on the phone or computer you ordered from. Open the shop there and pay again.\n\nIf the money has left your account, please don't pay again. Reply to this email and we will check it for you.",
    },
  },
  artworkReminder: {
    label: "Artwork reminder", when: "When we have waited 2 days for the customer’s artwork, and once more 3 days later. Working days, 10 am to 6 pm.", on: true, color: YELLOW, step: 1,
    details: { ...NOTE("What to change (only when you asked for a new file)", "Please send the back side in CMYK."), ...COMMON },
    wording: {
      subject: "We are waiting for your artwork: order {order}", headline: "Please send your artwork", button: "Send artwork",
      text: "Hello {name},\n\nWe can't start your order {order} yet, because we don't have all of its artwork.\n\nWhat to change: {note}\n\nPress the button below, sign in with your mobile number and upload the file for each design. If you have a question, just reply to this email.",
    },
  },
  artworkReceived: {
    label: "Artwork received", when: "When the customer has sent all the artwork.", on: true, color: BLUE, step: 1, details: COMMON,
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
  designerMessage: {
    label: "Message from the designer", when: "When a message your team wrote in the order’s chat is still unread after about 5 minutes.", on: true, color: BLUE, step: 1,
    details: { designer: { label: "Who wrote", sample: "Asha" }, message: { label: "The message", sample: "Should the barcode go on the back?" }, ...COMMON },
    wording: {
      subject: "{designer} wrote to you about order {order}", headline: "You have a new message", button: "Read and answer",
      text: "Hello {name},\n\n{designer}, who is working on the design for your order {order}, wrote to you:\n\n{message}\n\nPress the button below and sign in with your mobile number to answer.",
    },
  },
  approvalReminder: {
    label: "Approval reminder", when: "When a print design has waited 2 days for the customer’s answer, and once more 3 days later. Working days, 10 am to 6 pm.", on: true, color: PINK, step: 1, details: COMMON,
    wording: {
      subject: "Your print design is waiting for you: order {order}", headline: "Please check your design", button: "See and approve",
      text: "Hello {name},\n\nThe print design for your order {order} is still waiting for your answer. We start printing only after you approve it.\n\nPress the button below, sign in with your mobile number and check the design. Then approve it, or write what to change.",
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
    label: "Dispatched", when: "When every variant is marked done in Dispatch, and again when an AWB number is added or corrected.", on: true, color: BLUE, step: 4,
    details: { courier: { label: "Courier", sample: "Delhivery" }, awb: { label: "Tracking (AWB) number", sample: "1234567890" }, ...COMMON },
    wording: {
      subject: "Your order {order} is on its way", headline: "Your pouches are on the way", button: "See your order",
      text: "Hello {name},\n\nYour order {order} has been dispatched.\n\nCourier: {courier}\nTracking (AWB) number: {awb}\nGoing to: {address}\n\nYou can follow the parcel on the courier's website with the tracking number.",
    },
  },
  delivered: {
    label: "Delivered", when: "When you set the order to Delivered.", on: true, color: YELLOW, step: 4, details: COMMON,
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
  paymentReceived: {
    label: "Extra payment received", when: "When the customer has paid an extra amount your team asked for.", on: true, color: BLUE, step: null,
    details: { amount: { label: "Amount paid", sample: "₹1,160" }, reason: { label: "What it was for", sample: "200 extra pouches" }, ...COMMON },
    wording: {
      subject: "We received your payment of {amount}: order {order}", headline: "Payment received", button: "See your order",
      text: "Hello {name},\n\nThank you, we have received your extra payment for order {order}.\n\nAmount: {amount}\nFor: {reason}\n\nYou don't need to do anything now.",
    },
  },
  refunded: {
    label: "Refund sent", when: "When Razorpay says a refund went through. Needs the event refund.processed in the Razorpay webhook.", on: true, color: BLUE, step: null,
    details: { amount: { label: "Amount refunded", sample: "₹6,844" }, ...COMMON },
    wording: {
      subject: "Refund of {amount} for order {order}", headline: "Your refund is on its way", button: "",
      text: "Hello {name},\n\nWe have sent you a refund for your order {order}.\n\nAmount: {amount}\n\nIt goes back to the card, bank account or UPI you paid with. Banks usually show it within 5 to 7 working days.\n\nIf you don't see it after that, just reply to this email.",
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
  invoice: {
    label: "GST invoice", when: "When the accountant approves the invoice. The invoice goes with it as a PDF.", on: true, color: YELLOW, step: null,
    details: { number: { label: "Invoice number", sample: "INV/26-27/0001" }, amount: { label: "Invoice total", sample: "₹6,844.00" }, ...COMMON },
    wording: {
      subject: "Invoice {number} for order {order}", headline: "Your GST invoice", button: "See your order",
      text: "Hello {name},\n\nYour GST invoice for order {order} is attached to this email.\n\nInvoice number: {number}\nAmount: {amount}\n\nYou can also download it in Your orders. If a detail such as your GST number is not right, just reply to this email.",
    },
  },
  creditNote: {
    label: "Credit note", when: "When the accountant makes a credit note against an invoice. It goes with the email as a PDF.", on: true, color: BLUE, step: null,
    details: { number: { label: "Credit note number", sample: "CN/26-27/0001" }, amount: { label: "Amount credited", sample: "₹1,160.00" }, invoice: { label: "Invoice it corrects", sample: "INV/26-27/0001" }, reason: { label: "Reason", sample: "200 pouches less were delivered" }, ...COMMON },
    wording: {
      subject: "Credit note {number} for order {order}", headline: "Your credit note", button: "",
      text: "Hello {name},\n\nWe have made a credit note for your order {order}. It is attached to this email.\n\nCredit note number: {number}\nAgainst invoice: {invoice}\nAmount: {amount}\nReason: {reason}\n\nIf you have a question about this, just reply to this email.",
    },
  },
  kitSent: {
    label: "Sample kit sent", when: "When your team sets a sample kit to Sent, and again when its courier or AWB number is corrected.", on: true, color: BLUE, step: null, kit: true,
    details: {
      courier: { label: "Courier", sample: "Delhivery" }, awb: { label: "Tracking (AWB) number", sample: "1234567890" },
      name: COMMON.name, ref: { label: "Request number", sample: "PWM-KIT-12345" }, items: { label: "What was sent", sample: "Free sample kit" }, address: COMMON.address,
    },
    wording: {
      subject: "Your sample kit {ref} is on its way", headline: "Your sample kit is on the way", button: "",
      text: "Hello {name},\n\nWe have posted your free sample kit.\n\nCourier: {courier}\nTracking (AWB) number: {awb}\nGoing to: {address}\n\nWhen it arrives, feel the materials and check the sizes with your product. If you have a question, just reply to this email.",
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
};

/** The finished email: the subject, the same words as plain text, and the designed version (tables and inline styles, as mail apps need). */
export function renderCustomerEmail(k: CustomerEmailKey, w: CustomerWording, values: Record<string, string>, f: EmailFrame) {
  const kind = CUSTOMER_EMAILS[k];
  const line = (s: string) => fillWording({ subject: s, text: "" }, values).subject;
  const subject = line(w.subject), headline = line(w.headline), button = line(w.button);
  const body = teamNamed(fillWording({ subject: "", text: w.text }, values).text.replace(/\n{3,}/g, "\n\n"));
  const about = kind.kit ? `Request ${values.ref}` : `Order ${values.order}`;
  const text = [body, button && `${button}: ${f.link}`, `${about}\n${values.items}${kind.kit ? "" : `\nTotal: ${values.total}`}`, EMAIL_TEAM].filter(Boolean).join("\n\n");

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
<tr><td style="padding:22px 24px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid #111111;border-radius:12px;border-collapse:separate"><tr><td style="padding:14px 16px;${font};font-size:14px;line-height:1.5"><b>${escapeHtml(about)}</b><br>${escapeHtml(values.items).replace(/\n/g, "<br>")}${kind.kit ? "" : `<br><b>Total ${escapeHtml(values.total)}</b>`}</td></tr></table></td></tr>
<tr><td style="border-top:2px solid #111111;padding:14px 24px;${font};font-size:13px;line-height:1.5"><b>${EMAIL_TEAM}</b><br>Questions? Just reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
