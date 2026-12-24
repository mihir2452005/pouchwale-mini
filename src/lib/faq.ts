/** Questions answered on the home page. Each one carries a topic so visitors can narrow the list. */
export const FAQ_TOPICS = [
  { id: "ordering", name: "Ordering" },
  { id: "artwork", name: "Artwork" },
  { id: "payment", name: "Payment & login" },
  { id: "delivery", name: "Delivery" },
] as const;
export type FaqTopic = (typeof FAQ_TOPICS)[number]["id"];

// Draft answers built from the confirmed decisions. Final wording needs approval before launch.
export const FAQ = [
  ["What is the minimum order?", "500 pouches. You can also order 1,000 or 2,000 pouches in any type, finish and size.", "ordering"],
  ["How fast do you dispatch?", "Within 9 working days. The clock starts when our team approves your artwork and stops when your order is handed to the courier with an AWB number.", "delivery"],
  ["What if you miss the 9 days?", "You get a full refund of everything you paid - and you still receive your pouches. This does not apply if a delay is caused on your side (the clock restarts) or by events outside our control.", "delivery"],
  ["Why might I get more or fewer pouches?", "Every print run varies a little, so orders are ±200 pouches. If we make fewer, the missing pouches are refunded automatically. If we make more, you pay for the extra pouches before we dispatch.", "ordering"],
  ["Do I need artwork before paying?", "No. You upload it after payment: right after paying, or later in Your orders. Uploading is not approval - our artwork team checks every file before printing.", "artwork"],
  ["Is the 3D preview exact?", "It is illustrative. Screens cannot promise an exact colour match, and printed shades can differ slightly.", "artwork"],
  ["What is the difference between matte and gloss?", "They are different materials with different prices. Matte is soft and glare-free. Gloss is bright and shiny.", "ordering"],
  ["How do I pay?", "Online with Razorpay - UPI, cards or netbanking. Your order is marked paid only after our site verifies the payment.", "payment"],
  ["How do I log in?", "With your mobile number and a one-time password (OTP). No passwords to remember.", "payment"],
  ["Can I cancel?", "You can ask us to cancel, but there is no refund on cancellation.", "ordering"],
] as const satisfies readonly (readonly [string, string, FaqTopic])[];
