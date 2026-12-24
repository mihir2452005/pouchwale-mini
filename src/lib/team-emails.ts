/**
 * The team's emails (Admin → Team emails): who gets which kind, and what the order and artwork emails say. The admin
 * writes them in plain words with details in curly braces, e.g. "New order {order}". Shared by the screen and the server.
 */

export const TEAM_EVENTS = ["orders", "artwork", "sampleKit", "callback", "payments"] as const;
export type TeamEvent = (typeof TEAM_EVENTS)[number];
export const TEAM_EVENT_LABEL: Record<TeamEvent, string> = { orders: "New order", artwork: "Artwork", sampleKit: "Sample kit", callback: "Call back", payments: "Razorpay problem" };

export type TeamPerson = { name: string; email: string; gets: TeamEvent[] };

/** The emails whose wording can be changed. */
export const WORDED = ["orders", "artwork", "payments"] as const;
export type Worded = (typeof WORDED)[number];
export type Wording = { subject: string; text: string };

type Detail = { label: string; sample: string };
const ORDER: Record<string, Detail> = {
  order: { label: "Order number", sample: "PWM-123456" },
  name: { label: "Customer name", sample: "Test Customer" },
  mobile: { label: "Customer mobile", sample: "9000000000" },
  address: { label: "Delivery address", sample: "12 Sample Road, Ahmedabad 380001" },
  gstin: { label: "GSTIN", sample: "24ABCDE1234F1Z5" },
  designs: { label: "Designs ordered", sample: "1. Stand-Up · Medium · Matte · 1,000 pouches: ₹5,800" },
  total: { label: "Order total", sample: "₹6,844" },
  amounts: { label: "Price with GST and shipping", sample: "Subtotal ₹5,800 + GST ₹1,044 + shipping ₹0 = ₹6,844" },
  payment: { label: "Payment", sample: "Paid online" },
  paid: { label: "Paid or not paid", sample: "paid" },
  link: { label: "Link to the order", sample: "https://example.com/admin/orders/PWM-123456" },
};

export const TEAM_EMAILS: Record<Worded, { label: string; when: string; details: Record<string, Detail>; wording: Wording }> = {
  orders: {
    label: "New order email", when: "Sent when an order is placed (online payments: once it is paid).", details: ORDER,
    wording: {
      subject: "New order {order}: {total}, {name} ({paid})",
      text: "New order {order} on the website.\n\nCustomer: {name}\nMobile: {mobile}\nAddress: {address}\nGSTIN: {gstin}\n\nDesigns:\n{designs}\n\n{amounts}\nPayment: {payment}\n\nOpen the order: {link}",
    },
  },
  artwork: {
    label: "Artwork email", when: "Sent when the artwork for every design is in, and again for a new version. The files are attached, up to 17 MB in all.",
    details: {
      update: { label: "Artwork received / New artwork version", sample: "Artwork received" },
      artwork: { label: "What was sent", sample: "the artwork" },
      files: { label: "List of files", sample: "- PWM-123456-front.pdf (2.4 MB)" },
      ...ORDER,
    },
    wording: {
      subject: "{update}: {order} ({name})",
      text: "{name} ({mobile}) sent {artwork} for order {order}:\n\n{files}\n\nDesigns ordered:\n{designs}\n\nCheck it and approve it here: {link}",
    },
  },
  payments: {
    label: "Razorpay problem email",
    when: "Sent when a payment fails or can't be confirmed, when Razorpay can't be reached or refuses the keys, and for a failed refund or a dispute.",
    details: {
      problem: { label: "What the problem is", sample: "Payment failed" },
      reason: { label: "Reason", sample: "Payment was declined by the customer's bank." },
      todo: { label: "What to do", sample: "The customer can try again from the same page. If they don't, call them and offer help." },
      what: { label: "What was being paid", sample: "Order PWM-123456" },
      order: { label: "Order number", sample: "PWM-123456" },
      name: { label: "Customer name", sample: "Test Customer" },
      mobile: { label: "Customer mobile", sample: "9000000000" },
      amount: { label: "Amount", sample: "₹6,844" },
      payment: { label: "Razorpay payment id", sample: "pay_SAMPLE00000000" },
      time: { label: "Time", sample: "24 Dec 2026, 1:15 pm" },
      link: { label: "Link to open it", sample: "https://example.com/admin/orders/PWM-123456" },
    },
    wording: {
      subject: "Payment alert: {problem} {order}",
      text: "{problem}\n\nReason: {reason}\nWhat to do: {todo}\n\nFor: {what}\nCustomer: {name}\nMobile: {mobile}\nAmount: {amount}\nRazorpay payment: {payment}\nTime: {time}\n\nOpen it in admin: {link}",
    },
  },
};

const DETAIL = /\{(\w+)\}/g;
const detailsIn = (s: string) => [...s.matchAll(DETAIL)].map(m => m[1]);

/** Puts the details in. A line whose details are all empty (e.g. no GSTIN) is left out. */
export function fillWording(w: Wording, values: Record<string, string>) {
  const fill = (s: string) => s.replace(DETAIL, (_, k: string) => values[k] ?? "");
  const lines = w.text.trim().split("\n").filter(l => { const used = detailsIn(l); return !used.length || used.some(k => values[k]); });
  return { subject: fill(w.subject).replace(/\s+/g, " ").trim(), text: lines.map(fill).join("\n") };
}

export const samplesFor = (kind: Worded) => Object.fromEntries(Object.entries(TEAM_EMAILS[kind].details).map(([k, d]) => [k, d.sample]));

/** What is wrong with a wording, or null. */
export function wordingProblem(kind: Worded, w: Wording): string | null {
  if (!w.subject.trim()) return "Write the subject.";
  if (!w.text.trim()) return "Write the email.";
  const unknown = detailsIn(`${w.subject}\n${w.text}`).find(k => !Object.hasOwn(TEAM_EMAILS[kind].details, k));
  return unknown ? `{${unknown}} is not a detail you can use here. Pick one from the buttons.` : null;
}
