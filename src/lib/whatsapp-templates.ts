import type { UpdateEvent } from "@/server/whatsapp";

/**
 * The wording of the WhatsApp templates, to copy into WATI for approval (Admin → Customer updates). WATI keeps and sends
 * its own approved copy, so a change here reaches customers only once the template is changed there too. Our bot sends only templates whose name starts with mini_.
 * {name}, {order}… become {{1}}, {{2}}… in WATI, in the order they appear. WhatsApp refuses a text that starts or ends with one.
 */
type Template = { name: string; text: string; /** opens Your orders */ button: string };

export const TEMPLATE_FOOTER = "Pouchwale Mini";

export const WHATSAPP_TEMPLATES: Record<UpdateEvent, Template> = {
  orderConfirmed: { name: "mini_order_confirmed", button: "Send artwork",
    text: "✅ *Order confirmed*\n\nHello *{name}*, thank you for your order.\n\n📦 Order: *{order}*\n🛍️ Items: {items}\n💰 Total: *{total}*\n\n🎨 Next step: please send us your artwork." },
  artworkReceived: { name: "mini_artwork_received", button: "See your order",
    text: "🎨 *We have your artwork*\n\nHello *{name}*, thank you, all your files have reached us.\n\n📦 Order: *{order}*\n\n👀 Our team is checking them now. Next we send you the print design to approve." },
  artworkChanges: { name: "mini_artwork_changes", button: "Send new artwork",
    text: "✏️ *Your artwork needs a small change*\n\nHello *{name}*, we checked your files.\n\n📦 Order: *{order}*\n📝 Please change: {note}\n\nUpload the new file in Your orders and we will carry on." },
  artworkToApprove: { name: "mini_design_to_approve", button: "See and approve",
    text: "🖼️ *Your print design is ready*\n\nHello *{name}*, please check every word, colour and barcode.\n\n📦 Order: *{order}*\n\n👍 We start printing only after you approve it." },
  artworkApproved: { name: "mini_artwork_approved", button: "Track your order",
    text: "✅ *Artwork approved*\n\nHello *{name}*, your pouches are next in line for printing.\n\n📦 Order: *{order}*\n📅 Dispatch by: *{dispatchBy}*\n\nYou don’t need to do anything now." },
  inProduction: { name: "mini_order_in_production", button: "Track your order",
    text: "🏭 *Your pouches are being made*\n\nHello *{name}*, your order is now in production.\n\n📦 Order: *{order}*\n📅 Dispatch by: *{dispatchBy}*\n\nWe will message you when it leaves our factory." },
  dispatched: { name: "mini_order_dispatched", button: "See your order",
    text: "🚚 *Your pouches are on the way*\n\nHello *{name}*, your order has left our factory.\n\n📦 Order: *{order}*\n🏢 Courier: *{courier}*\n🔎 Tracking number: *{awb}*\n\nYou can follow the parcel on the courier’s website." },
  delivered: { name: "mini_order_delivered", button: "See your order",
    text: "🎁 *Your pouches have arrived*\n\nHello *{name}*, your order is marked as delivered.\n\n📦 Order: *{order}*\n\n🙏 Thank you for choosing Pouchwale Mini. All the details stay in Your orders." },
  cancelled: { name: "mini_order_cancelled", button: "See your order",
    text: "❌ *Your order is cancelled*\n\nHello *{name}*, your order has been cancelled.\n\n📦 Order: *{order}*\n📝 Reason: {note}\n\nYou can see the details in Your orders." },
  paymentRequest: { name: "mini_payment_request", button: "Pay now",
    text: "💳 *A payment is due*\n\nHello *{name}*, there is an extra payment on your order.\n\n📦 Order: *{order}*\n💰 Amount: *{amount}*\n📝 For: {reason}\n\nYou can pay safely online in Your orders." },
};

/** WATI asks for an example of every {{1}}, {{2}}… */
const EXAMPLES: Record<string, string> = {
  name: "Rahul", order: "PWM-123456", items: "Stand-Up · Medium · Matte · 1,000 pouches", total: "₹6,844", dispatchBy: "Tue, 12 Jan",
  courier: "Delhivery", awb: "1234567890", amount: "₹1,160", reason: "200 extra pouches", note: "Please send the back side in CMYK",
};

/** One template as WATI wants it, and as the customer sees it. */
export function forMeta(k: UpdateEvent) {
  const { name, text, button } = WHATSAPP_TEMPLATES[k], keys = [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
  const example = (key: string) => (k === "cancelled" && key === "note" ? "Cancelled at your request" : EXAMPLES[key]);
  return {
    name, button, body: keys.map(x => `{${x}}`).join("\n"), examples: keys.map(example),
    text: text.replace(/\{(\w+)\}/g, (_, x: string) => `{{${keys.indexOf(x) + 1}}}`),
    preview: text.replace(/\{(\w+)\}/g, (_, x: string) => example(x)),
  };
}
