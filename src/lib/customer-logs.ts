/** The kinds of entries in Admin → Customer logs, in the order of its filter. */
export const LOG_KINDS = {
  otp: "OTP", signin: "Sign-in", site: "Steps on the site", order: "Orders", payment: "Payments", artwork: "Artwork and design",
  address: "Address changes", chat: "Chat", kit: "Sample kits", message: "Emails and WhatsApp",
} as const;
export type LogKind = keyof typeof LOG_KINDS;
export const isLogKind = (v: unknown): v is LogKind => typeof v === "string" && Object.hasOwn(LOG_KINDS, v);
