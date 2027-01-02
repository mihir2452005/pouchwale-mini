/**
 * The team's emails (Admin → Team emails): who gets which kind, and what the order and artwork emails say. The admin
 * writes them in plain words with details in curly braces, e.g. "New order {order}". Shared by the screen and the server.
 */

/** The name under every email, to customers and to the team. */
export const EMAIL_TEAM = "Pouchwale Mini team";

/** A line with only our name on it, in another way: "PouchWale Team", "Gujarat Print Pack Publications Pvt Ltd". */
const OTHER_NAME = /^[-–—]?\s*(the\s+|team\s+)?(pouch\s*wale(\s*mini)?(\s+team)?|gujarat\s*print\s*pack(\s+publications?)?(\s+(pvt|private)\.?\s*(ltd|limited)\.?)?)[.,]?$/i;
export const teamNamed = (text: string) => text.split("\n").map(l => (OTHER_NAME.test(l.trim()) ? EMAIL_TEAM : l)).join("\n");

/** The text of an email, with our name as its last line (once). */
export function signed(text: string) {
  const t = teamNamed(text).trimEnd();
  return t === EMAIL_TEAM || t.endsWith(`\n${EMAIL_TEAM}`) ? t : `${t}\n\n${EMAIL_TEAM}`;
}

export const TEAM_EVENTS = ["orders", "artwork", "sampleKit", "callback", "payments", "design", "po", "production", "dispatch", "invoices"] as const;
export type TeamEvent = (typeof TEAM_EVENTS)[number];
export const TEAM_EVENT_LABEL: Record<TeamEvent, string> = { orders: "New order", artwork: "Artwork", sampleKit: "Sample kit", callback: "Call back", payments: "Razorpay problem", design: "Artwork to design", po: "New PO", production: "Production steps", dispatch: "Morning list", invoices: "Invoices" };

export type TeamPerson = { name: string; email: string; gets: TeamEvent[] };

/** The emails whose wording can be changed. */
export const WORDED = ["orders", "artwork", "design", "po", "payments"] as const;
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
  itemcodes: { label: "Item codes", sample: "DG 1001: Stand-Up · Medium · Matte · 1,000 pouches (variant 1 of 2)" },
  total: { label: "Order total", sample: "₹6,844" },
  amounts: { label: "Price with GST and shipping", sample: "Subtotal ₹5,800 + GST ₹1,044 + shipping ₹0 = ₹6,844" },
  payment: { label: "Payment", sample: "Paid online" },
  paid: { label: "Paid or not paid", sample: "paid" },
  link: { label: "Link to the order", sample: "https://example.com/admin/orders/PWM-123456" },
};

/** The original wordings of before: a saved copy of exactly one of these gets today's (a wording the admin wrote is kept). */
const ORDERS_BEFORE = "New order {order} on the website.\n\nCustomer: {name}\nMobile: {mobile}\nAddress: {address}\nGSTIN: {gstin}\n\nDesigns:\n{designs}\n\n{amounts}\nPayment: {payment}\n\nOpen the order: {link}";

const ORDERS_WITH_CODES = ORDERS_BEFORE.replace("{amounts}", "Item codes:\n{itemcodes}\n\n{amounts}");
export const OLD_WORDINGS: Partial<Record<Worded, { subjects: string[]; texts: string[] }>> = {
  orders: { subjects: [], texts: [ORDERS_BEFORE, ORDERS_WITH_CODES] },
  po: {
    subjects: ["PO to make: order {order} ({codes})"],
    texts: ["Order {order} from {name} needs a PO.\n\nItem codes:\n{itemcodes}\n\nPouches in all: {pouches}\n\nMake the PO, then enter its number here: {link}"],
  },
  artwork: { subjects: [], texts: ["{name} ({mobile}) sent {artwork} for order {order}:\n\n{files}\n\nDesigns ordered:\n{designs}\n\nCheck it and approve it here: {link}"] },
};

export const TEAM_EMAILS: Record<Worded, { label: string; when: string; details: Record<string, Detail>; wording: Wording }> = {
  orders: {
    label: "New order email", when: "Sent when an order is placed (online payments: once it is paid). The same people get a short fixed email when an order is approved, dispatched, delivered or cancelled, an extra payment comes in, or a customer changes the address.", details: ORDER,
    wording: {
      subject: "New order {order}: {total}, {name} ({paid})",
      text: "New order {order} on the website.\n\nCustomer: {name}\nMobile: {mobile}\nAddress: {address}\nGSTIN: {gstin}\n\nDesigns:\n{designs}\n\n{amounts}\nPayment: {payment}\n\nOpen the order: {link}",
    },
  },
  po: {
    label: "New PO email", when: "Sent each time a customer approves a variant, with the production order attached as a PDF. It shows no prices, phone number or address.",
    details: {
      po: { label: "PO number", sample: "26-27/1" },
      codes: { label: "Item code", sample: "DG 1001" },
      order: ORDER.order, name: ORDER.name,
      variant: { label: "What to make", sample: "Stand-Up · Medium · Matte · 1,000 pouches (variant 1 of 2)" },
      dims: { label: "Size in mm", sample: "H 240 × W 160 mm, gusset 90 mm" },
      layers: { label: "Layers", sample: "Layer 1: Matt BOPP, 20 micron\nLayer 2: White METPET, 23 micron\nLayer 3: Natural LowSIT LDPE, 50 micron" },
      pouches: { label: "Pouches", sample: "1,000" },
      itemcodes: { label: "Item code with what to make", sample: "DG 1001: Stand-Up · Medium · Matte · 1,000 pouches (variant 1 of 2)" },
      link: { label: "Link to the PO", sample: "https://example.com/admin/purchase-orders/PWM-123456" },
    },
    wording: {
      subject: "PO {po}: {codes}, order {order}",
      text: "PO {po} is ready for printing. The production order is attached.\n\nItem code: {codes}\nOrder: {order}, {name}\nMake: {variant}\nSize: {dims}\nPouches: {pouches}\n\n{layers}\n\nOpen the PO: {link}",
    },
  },
  design: {
    label: "Artwork to design email", when: "Sent when artwork goes to the designer, who always gets it at the email they log in with (the customer’s files are attached, up to 17 MB in all), and when the customer asks for changes. The same people get a short fixed email when the customer approves a variant. It shows no prices, phone number or address.",
    details: {
      what: { label: "New design / Changes asked", sample: "New artwork to design" },
      order: ORDER.order, name: ORDER.name,
      note: { label: "Note to the designer, or what the customer wants changed", sample: "Please move the barcode to the back." },
      variants: { label: "Variants to make", sample: "- Stand-Up · Medium · Matte · 1,000 pouches (variant 1 of 2)" },
      files: { label: "List of files", sample: "- PWM-123456-front.pdf (2.4 MB)" },
      link: { label: "Link to upload the design", sample: "https://example.com/admin/artwork/PWM-123456" },
    },
    wording: {
      subject: "{what}: order {order} ({name})",
      text: "{what} for order {order} from {name}.\n\nNote: {note}\n\nMake:\n{variants}\n\nThe customer’s files:\n{files}\n\nMake it in the company format and upload it here: {link}",
    },
  },
  artwork: {
    label: "Artwork email", when: "Sent when the artwork for every design is in, and again for a new version. The files are attached, up to 17 MB in all. CorelDRAW (CDR) files are not attached: download them from the order.",
    details: {
      update: { label: "Artwork received / New artwork version", sample: "Artwork received" },
      artwork: { label: "What was sent", sample: "the artwork" },
      files: { label: "List of files", sample: "- PWM-123456-front.pdf (2.4 MB)" },
      ...ORDER,
    },
    wording: {
      subject: "{update}: {order} ({name})",
      text: "{name} ({mobile}) sent {artwork} for order {order}:\n\n{files}\n\nDesigns ordered:\n{designs}\n\nCheck it and send it to the designer here: {link}",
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
