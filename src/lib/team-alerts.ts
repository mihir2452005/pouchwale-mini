/**
 * WhatsApp alerts to the team's own numbers (Admin → Team alerts). The admin writes the message in plain words with
 * details in curly braces, e.g. "New order {order} from {name}". Meta wants the same text as a template with {{1}},
 * {{2}}…: both that text and what fills each number are made from the message, so they can never be out of step here.
 * Shared by the admin screen (preview) and the server (sending).
 */

export const ALERT_KINDS = ["orders", "artwork"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

type Detail = { label: string; sample: string };
const ORDER: Record<string, Detail> = {
  order: { label: "Order number", sample: "PWM-123456" },
  name: { label: "Customer name", sample: "Test Customer" },
  mobile: { label: "Customer mobile", sample: "9000000000" },
  items: { label: "What was ordered", sample: "Stand-Up · Medium · Matte · 1,000 pcs" },
  total: { label: "Order total", sample: "₹6,844" },
  payment: { label: "Payment", sample: "Paid online" },
  address: { label: "Delivery address", sample: "12 Sample Road, Ahmedabad 380001" },
  city: { label: "City", sample: "Ahmedabad" },
  gstin: { label: "GSTIN", sample: "24ABCDE1234F1Z5" },
  link: { label: "Link to the order in admin", sample: "https://example.com/admin/orders/PWM-123456" },
};

export const ALERTS: Record<AlertKind, { label: string; when: string; details: Record<string, Detail>; message: string; template: string }> = {
  orders: {
    label: "New order", when: "Sent when an order is placed (online payments: once it is paid).", details: ORDER, template: "team_new_order",
    message: "New order {order} on the website.\n\nCustomer: {name}\nMobile: {mobile}\nOrdered: {items}\nTotal: {total}\nPayment: {payment}\n\nOpen the order: {link}\n\nPouchwale Mini team alert",
  },
  artwork: {
    label: "Artwork received", when: "Sent when the customer has sent the artwork for every design, and again when they send a new version.",
    details: { artwork: { label: "What was sent", sample: "Artwork for all 2 designs" }, ...ORDER }, template: "team_artwork_received",
    message: "Artwork is in for order {order}.\n\nCustomer: {name}\nMobile: {mobile}\nSent: {artwork}\nOrdered: {items}\n\nCheck and approve it: {link}\n\nPouchwale Mini team alert",
  },
};

export type AlertSetting = { on: boolean; people: { name: string; mobile: string }[]; message: string; template: string; language: string };
export type AlertSettings = Record<AlertKind, AlertSetting>;

const DETAIL = /\{(\w+)\}/g;

/** The details a message uses, in order: the first fills {{1}}, the second {{2}}… */
export const detailsIn = (message: string) => [...message.matchAll(DETAIL)].map(m => m[1]);

/** The text to paste in Meta as the template's body. */
export function metaText(message: string) {
  let n = 0;
  return message.trim().replace(DETAIL, () => `{{${++n}}}`);
}

export const fillAlert = (message: string, values: Record<string, string>) => message.trim().replace(DETAIL, (_, k: string) => values[k] || "-");

/** Why Meta would refuse this message as a template, or null when it is fine. */
export function messageProblem(kind: AlertKind, message: string): string | null {
  const text = message.trim();
  if (!text) return "Write the message.";
  const unknown = detailsIn(text).find(k => !Object.hasOwn(ALERTS[kind].details, k));
  if (unknown) return `{${unknown}} is not a detail you can use here. Pick one from the list.`;
  if (/^\{\w+\}/.test(text) || /\{\w+\}[\s.,!?]*$/.test(text)) return "Meta doesn’t allow a message to start or end with a detail. Add a few words before or after it.";
  if (/\}\s*\{/.test(text)) return "Put a word between two details that are next to each other (a Meta rule).";
  if (/\n{3,}/.test(text)) return "Use at most one empty line in a row (a Meta rule).";
  if (text.length > 700) return "Keep the message under 700 letters, so the details fit too.";
  return null;
}
