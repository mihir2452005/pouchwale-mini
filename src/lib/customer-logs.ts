/** The kinds of entries in Admin → Customer logs, in the order of its filter. */
export const LOG_KINDS = {
  order: "Orders", payment: "Payments", artwork: "Artwork and design", chat: "Chat", kit: "Sample kits", address: "Address changes",
  site: "Steps on the site", signin: "Sign-ins", otp: "OTPs", message: "Emails and WhatsApp",
} as const;
export type LogKind = keyof typeof LOG_KINDS;
export const isLogKind = (v: unknown): v is LogKind => typeof v === "string" && Object.hasOwn(LOG_KINDS, v);

/** What an entry is called in plain words. Anything not listed here already is. */
const SAID: Record<string, string> = {
  "Order placed": "Placed an order", "Order cancelled": "The order was cancelled", "Payment received": "Paid", "Payment failed": "Tried to pay, but it failed", "Extra payment received": "Paid an extra amount",
  "Artwork sent": "Sent the artwork", "Asked to change the design": "Asked us to change the design", "Design approved": "Approved the design", "Delivery address changed": "Changed the delivery address",
  "Message from the customer": "Wrote a message", "Sample kit asked for": "Asked for a sample kit", "Call-back asked for": "Asked for a call back", "Sample kit shipping paid": "Paid the sample kit shipping", "Sample kit sent": "We sent the sample kit",
  "OTP sent": "Asked for an OTP", "OTP not sent: SMS problem": "Asked for an OTP, but the SMS failed", "OTP not sent: limit reached": "Asked for too many OTPs", "Signed out by the team": "We signed them out",
};
export const said = (kind: LogKind, what: string) => (kind === "site" ? `Opened: ${what}` : what.startsWith("Answer from ") ? `${what.slice(12)} answered` : SAID[what] ?? what);
/** Done by us, not by the customer. The database picks a customer's last step with the same rule (customer-logs.ts). */
export const isOurs = (kind: LogKind, what: string) => kind === "message" || what.startsWith("Answer from ") || ["Order cancelled", "Sample kit sent", "Signed out by the team"].includes(what);

/** The boxes on top of the list: each is a group of customers, and opens it. */
export const LOG_GROUPS = {
  order: { label: "Placed an order", note: "At least one order", orders: true },
  failed: { label: "Payment failed", note: "Tried to pay and has not paid since", orders: true },
  artwork: { label: "Artwork or design", note: "Sent, approved or asked to change", orders: true },
  chat: { label: "Wrote a message", note: "In the chat with the designer", orders: true },
  kit: { label: "Asked for a sample kit", note: "Paid or not paid", orders: false },
  noentry: { label: "Did not finish the OTP", note: "Asked for a code and never signed in", orders: false },
} as const;
export type LogGroup = keyof typeof LOG_GROUPS;
export const isLogGroup = (v: unknown): v is LogGroup => typeof v === "string" && Object.hasOwn(LOG_GROUPS, v);

export const LOG_PERIODS = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["all", "All time"]] as const;
/** 30 days, or all time for a search: somebody looked up by name must be found however long ago they came. */
export const logPeriod = (days: string | undefined, q: string | undefined) => LOG_PERIODS.find(p => p[0] === days)?.[0] ?? (q ? "all" : "30");
/** The start of the first day of the period, in India. */
export function periodStart(period: string, now = new Date()) {
  if (period === "all") return undefined;
  const today = new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
  return new Date(new Date(`${today}T00:00:00+05:30`).getTime() - (Number(period) - 1) * 864e5);
}
