import { z } from "zod";
import type { Field, ItemSubField } from "./fields";
import { CONTENT, defaultContent, type Content, type ContentKey } from "./registry";
import { ELEMENT_ID, HEX, OWN_OFFSET } from "./layout";

/** The visual editor's changes (layout.ts), as an admin may save them. */
const AdjustSchema = z.object({
  t: z.string().regex(OWN_OFFSET).optional(),
  x: z.number().finite().min(-3000).max(3000).optional(),
  y: z.number().finite().min(-3000).max(3000).optional(),
  s: z.number().finite().min(0.1).max(5).optional(),
  r: z.number().finite().min(-360).max(360).optional(),
  c: z.string().regex(HEX).optional(),
  b: z.string().regex(HEX).optional(),
  h: z.boolean().optional(),
  f: z.number().finite().min(6).max(400).optional(),
  w: z.number().int().min(100).max(900).optional(),
  o: z.number().finite().min(0).max(1).optional(),
  k: z.number().finite().min(0).max(999).optional(),
  n: z.number().int().min(-50).max(50).optional(),
});
const LayoutSchema = z.record(z.string().regex(ELEMENT_ID).max(240), z.object({ d: AdjustSchema.optional(), m: AdjustSchema.optional() }))
  .refine(m => Object.keys(m).length <= 300, "Too many parts.");
const ColorSchema = z.string().regex(HEX);

const MAX_TEXT = 5000;
const subSchema = (f: ItemSubField) =>
  f.type === "lines" ? z.array(z.string().max(300)).max(50) : z.string().max(f.type === "text" ? 300 : MAX_TEXT);

export function fieldSchema(f: Field): z.ZodType {
  switch (f.type) {
    case "text": return z.string().max(300);
    case "textarea": return z.string().max(MAX_TEXT);
    case "lines": return z.array(z.string().trim().max(300)).max(100);
    case "image": return z.string().uuid().nullable();
    case "color": return ColorSchema;
    case "layout": return LayoutSchema;
    case "items": {
      const shape = Object.fromEntries(Object.entries(f.fields).map(([k, sf]) => [k, subSchema(sf)]));
      const list = z.array(z.object(shape)).max(100);
      return f.fixedCount ? list.length(f.default.length) : list;
    }
  }
}

export const isContentKey = (k: string): k is ContentKey => Object.hasOwn(CONTENT, k);

/** The shop's wording uses the short dash "-" only: a long one (\u2014), typed or pasted in Admin or saved earlier, becomes short. */
export function shortDashes<T>(v: T): T {
  if (typeof v === "string") return v.replace(/(?<=\S)\u2014(?=\S)/g, " - ").replace(/\u2014/g, "-") as T;
  if (Array.isArray(v)) return v.map(shortDashes) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shortDashes(x)])) as T;
  return v;
}

/** The shop counts in "pouches", never "pieces" or "pcs": wording saved in Admin before that change follows it too. */
export function inPouches<T>(v: T): T {
  if (typeof v === "string") return v.replace(/\bpieces of any pouch\b/g, "pouches in any type").replace(/\bpieces\b/g, "pouches").replace(/\bPieces\b/g, "Pouches")
    .replace(/\bPIECES\b/g, "POUCHES").replace(/\bpcs\b/gi, "pouches").replace(/\/pc\b/g, "/pouch") as T;
  if (Array.isArray(v)) return v.map(inPouches) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inPouches(x)])) as T;
  return v;
}

/** Sizes read height × width × gusset: wording saved in Admin while it was width first follows the new order too. */
export function heightFirst<T>(v: T): T {
  if (typeof v === "string") return v.replace(/\{w\} × \{h\} × \{g\}/g, "{h} × {w} × {g}").replace(/\{w\} × \{h\}/g, "H {h} × W {w}")
    .replace(/\{w\} mm wide, \{h\} mm high/g, "{h} mm high, {w} mm wide")
    .replace(/\bWidth × height\b/g, "Height × width").replace(/\bWidth, height\b/g, "Height, width") as T;
  if (Array.isArray(v)) return v.map(heightFirst) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, heightFirst(x)])) as T;
  return v;
}

const CUSTOMER_APPROVES: [string, string][] = [
  ["Our artwork team checks every file, and the {days}-day clock starts the day we approve it.", "Our artwork team checks every file and prepares the print design. The {days}-day clock starts the day you approve that design."],
  ["Our artwork team checks every file, and the {days}-day clock starts the day we approve them.", "Our artwork team checks every file and prepares the print designs. The {days}-day clock starts the day you approve them all."],
  ["Our artwork team will check it and contact you if anything needs changing.", "Our artwork team checks it and prepares the print design. You approve that design here before anything is printed."],
  ["Our team checked your file. The {days}-day clock starts now.", "You approved the print design. The {days}-day clock starts now."],
  ["The clock starts the day our team approves your artwork.", "The clock starts the day you approve our print design."],
  ["Send your files early so our team has time to check them.", "Send your files early so our team has time to prepare the print design."],
  ["Uploading is not approval: our artwork team checks every file before printing.", "Uploading is not approval: our artwork team checks every file and prepares a print design, and we print only after you approve that design in Your orders."],
  ["Please check the size, wording and layout before you send your files. We print what you send, so a mistake in your design is not a print defect.", "Please check the size, wording and layout before you approve the print design. We print what you approve, so a mistake in an approved design is not a print defect."],
  ["The clock starts when our team approves your artwork and stops", "The clock starts when you approve our print design and stops"],
  ["Once our team has approved your artwork, the order goes to print", "Once you have approved the print design, the order goes to print"],
];
/** The customer approves our print design (it used to be our team that approved the file): wording saved in Admin before that says so too. */
export function customerApproves<T>(v: T): T {
  if (typeof v === "string") return CUSTOMER_APPROVES.reduce((s, [a, b]) => s.replace(a, b), v as string) as T;
  if (Array.isArray(v)) return v.map(customerApproves) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, customerApproves(x)])) as T;
  return v;
}

/** The shop counts its own visits (a random number in a cookie): a cookie policy saved in Admin before that says so too. */
export function visitsCounted<T>(v: T): T {
  if (typeof v === "string") return v.replace("We only keep what makes the shop work.", "We only keep what makes the shop work, and a random number to count visits.")
    .replace("No advertising cookies, no third-party tracking and no analytics today.", "No advertising cookies and no third-party tracking. We count visits ourselves, with one cookie that holds a random number for up to a year. It never holds your name, mobile number or address.")
    .replace("If we add analytics or login sessions, we will list them", "If we add anything else, we will list it") as T;
  if (Array.isArray(v)) return v.map(visitsCounted) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visitsCounted(x)])) as T;
  return v;
}

/** The customer journey (Admin → Customers) is part of the policies: the same sentences saved in Admin before that say so too. */
const JOURNEY: [string, string][] = [
  ["Short version: no advertising or tracking cookies. We only keep what makes the shop work, and a random number to count visits.", "Short version: no advertising cookies and no third-party tracking. We only keep what makes the shop work, and a random number to see how our shop is used."],
  ["We count visits ourselves, with one cookie that holds a random number for up to a year. It never holds your name, mobile number or address.", "We record visits ourselves, with one cookie that holds a random number for up to a year. The cookie never holds your name, mobile number or address. Once you give us your mobile number, we link that random number to it, as our [privacy policy](?legal=privacy) explains."],
  ["To make and deliver your pouches, send order updates, fill in your details when you order again and ring you back when you ask us to. Nothing else.", "To make and deliver your pouches, send order updates, fill in your details when you order again and ring you back when you ask us to. We use the record of your visits to see where customers get stuck, so that we can help them and improve our shop. Nothing else."],
];
const KIT_LINE = "- What you type into the sample kit form on our home page.", USE_LINE = "- What you type into the sample kit form on our home page.\n- How you use our shop: which steps you open, which buttons you press, when and for how long, what you choose while you design a pouch, the price you see and any problem you meet there, and whether you use a phone, tablet or computer. Once you give us your mobile number, we link this to it, including your earlier visits in the same browser. We delete it after about 13 months.";
export function journeyTold<T>(v: T): T {
  if (typeof v === "string") {
    const s = JOURNEY.reduce((t, [a, b]) => t.replace(a, b), v as string);
    if (s.includes("How you use our shop:")) return s.replace("which steps you open, when and for how long, and whether you use", "which steps you open, when and for how long, what you choose while you design a pouch, the price you see and any problem you meet there, and whether you use")
      .replace("which steps you open, when and for how long, what you choose", "which steps you open, which buttons you press, when and for how long, what you choose") as T;
    return s.replace(KIT_LINE, USE_LINE) as T;
  }
  if (Array.isArray(v)) return v.map(journeyTold) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, journeyTold(x)])) as T;
  return v;
}

/** Artwork is taken as PDF, CDR or AI only: wording saved in Admin while JPG and PNG were taken says so too. */
export function printFormats<T>(v: T): T {
  if (typeof v === "string") return v.replace("Only PDF, JPG or PNG files", "Only PDF, CDR (CorelDRAW) or AI (Adobe Illustrator) files")
    .replace("a PDF, JPG or PNG file", "a PDF, CDR or AI (Adobe Illustrator) file").replace(/^Any artwork file works$/, "PDF, CDR or AI artwork")
    .replace("send a CMYK PDF. RGB files, including every PNG, are converted", "make your file in CMYK. RGB files are converted") as T;
  if (Array.isArray(v)) return v.map(printFormats) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, printFormats(x)])) as T;
  return v;
}

/** The allowance is for each variant, not for the whole order: wording saved in Admin before that says so too. */
export function eachVariant<T>(v: T): T {
  if (typeof v === "string") return v.replace(/Your order is ±\{tolerance\} pouches(?: per variant)?\./g, "Each variant will be + or - {tolerance} pouches.")
    .replace(/Quantities can vary by ±\{tolerance\} pouches\./g, "Each variant will be + or - {tolerance} pouches.")
    .replace(/so orders are ±\{tolerance\} pouches\./g, "so each variant will be + or - {tolerance} pouches.")
    .replace(/±\{tolerance\} adjustments settled\./g, "+ or - {tolerance} adjustments settled for each variant.") as T;
  if (Array.isArray(v)) return v.map(eachVariant) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, eachVariant(x)])) as T;
  return v;
}

/** Our liability is money back for a late dispatch, a refund for missing pouches, and a replacement or refund for a genuine defect: the earlier wordings saved in Admin before that become it too. */
const EARLIER_LIABILITY = [
  "If we are at fault, the most we pay is the price you paid for the order. We do not cover indirect losses, such as lost profit, lost sales or the product packed in the pouches.\n\nNothing in these terms takes away rights that the law gives you, or our dispatch promise above.",
  "Our liability is limited to money back only, in two cases:\n\n- if we dispatch late, we refund what you paid, as set out in our dispatch promise above;\n- if we dispatch fewer pouches than you ordered, we refund the price of the missing pouches.\n\nWe do not cover any other loss, such as lost profit, lost sales or the product packed in the pouches.\n\nNothing in these terms takes away rights that the law gives you, or our dispatch promise above.",
  "Our liability is limited to money back only: if we dispatch late, as set out in our Terms, or if we dispatch fewer pouches than you ordered, for the missing pouches. We do not cover any other loss.",
  "Our liability is limited to money back in case of late dispatch.",
  "Our liability is limited to money back in case of late dispatch, and to a replacement or refund of the defective pouches in case of a genuine defect.",
];
export function lateDispatchOnly<T>(v: T): T {
  if (typeof v === "string") return EARLIER_LIABILITY.reduce((s, old) => s.replace(old, "Our liability is limited to money back in case of late dispatch, a refund for missing pouches, and a replacement or refund of the defective pouches in case of a genuine defect."), v as string) as T;
  if (Array.isArray(v)) return v.map(lateDispatchOnly) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lateDispatchOnly(x)])) as T;
  return v;
}

/** Grammar put right in the shop's words: the same sentences saved in Admin before that follow. */
const GRAMMAR: [string, string][] = [
  ["send order updates, fill in your details when you order again and ring you back when you ask us to.", "send order updates and fill in your details when you order again."],
  ["PouchWale is a brand name used for marketing purposes by / a brand of Gujarat Print Pack.", "PouchWale is a brand of Gujarat Print Pack, and the name is used for marketing purposes."],
  ["(distinguished from other similar name brands by our web domain", "(distinguished from other brands with similar names by our web domain"],
  ["Printed pouches are custom manufactured products", "Printed pouches are custom-manufactured products"],
  ["Artwork approval received from the customer is a global printing industry benchmark.", "Getting the customer's approval of the artwork is a global printing industry standard."],
  ["Claims will not be accepted if material supplied is in line with the artwork", "Claims will not be accepted if the material supplied is in line with the artwork"],
  ["we can accommodate revisions up to 3 times.", "we can accommodate up to 3 revisions."],
  ["We will try to intimate you of any issues with your artwork or files or selection of materials as well as on other aspects of pouches / laminates, however we do not guarantee to be able to find all issues.", "We will try to inform you of any issues with your artwork, files or choice of materials, and with other aspects of the pouches / laminates. However, we do not guarantee that we will find every issue."],
  ["Colour to colour misregistration", "Colour-to-colour misregistration"],
  ["Printing: 2-3 mm joint line may be visible at top / bottom of artwork on roll form laminates", "Printing: a 2-3 mm joint line may be visible at the top / bottom of the artwork on roll-form laminates"],
  ["colours can vary depending on substrates, printing process, inks, and a variety of other parameters.", "colours can vary depending on the substrate, printing process, inks and a variety of other parameters."],
  ["but chances of variation are high.", "but the chances of variation are high."],
  ["do not have any correlation to the final print.", "do not have any correlation with the final print."],
  ["(window not possible in that case)", "(a window is not possible in that case)"],
  ["the advance payment would be adjusted first against the outstanding amount, and the balance would be refunded within", "the advance payment will first be adjusted against the outstanding amount, and the balance will be refunded within"],
  ["if you find a print or making defect.", "if you find a printing or manufacturing defect."],
  ["against short run pouch industry norms.", "against short-run pouch industry norms."],
  ["a refund against the defective quantity.", "a refund for the defective quantity."],
  ["- A note that you have watched the intro film, so it does not play again.", "- When you sign in, a cookie that keeps you signed in to Your orders."],
  ["These are kept in your browser’s local storage on your device. They are not sent to us with every page, and clearing your browser data removes them.", "Your cart and recent orders are kept in your browser’s local storage on your device and are not sent to us with every page. The cookies are sent only to our own website. Clearing your browser data removes all of them."],
  ["Sign in with the mobile you ordered with to", "Sign in with the mobile number you ordered with to"],
  ["Login with your mobile", "Sign in with your mobile number"],
  ["Printing with a matt finish makes all colours appear muted and less vibrant compared to printing on a glossy finish. Even with the same artwork, printed on matt vs gloss, there will be significant difference in colour vibrancy and shade.", "Printing with a matte finish makes all colours appear muted and less vibrant compared to printing on a gloss finish. Even with the same artwork, printed on matte vs gloss, there will be a significant difference in colour vibrancy and shade."],
  ["Monitors display colours in RGB, printing is done in CMYK.", "Monitors display colours in RGB, while printing is done in CMYK."],
  ["We will print your artwork as per the file received, however not all printing processes are the same, hence files may print differently based on the process.", "We will print your artwork as per the file received. However, printing processes differ, so files may print differently based on the process."],
  ["Your okay or approval on our artwork will be considered as an approval for all aspects of production.", "Your approval of our artwork will be considered approval of all aspects of production."],
  ["Once an artwork is approved", "Once artwork is approved"],
  ["Having a backing layer such as a white LDPE or MET PET or Foil gives", "A backing layer such as white LDPE, MET PET or foil gives"],
  ["unable to fulfill", "unable to fulfil"],
  ["One variant less", "One fewer variant"],
  ["One variant more", "One more variant"],
  ["Six quick choices with the price updating as you go - then check out right below.", "Five quick choices with the price updating as you go - then check out from your cart."],
];
/** Short texts: only when they are the whole text, never inside another sentence. */
const GRAMMAR_WHOLE: Record<string, string> = {
  "Full today": "Not available",
  "Our machines are almost booked for today. The full quantities open again tomorrow.": "Our machines are almost booked for today. The other quantities open again tomorrow.",
  "Draft - pending legal review": "",
  "We approve and print": "You approve, we print",
  "Artwork approved within {approvalDays} days of ordering: dispatch time guaranteed.": "Approve your artwork within {approvalDays} days of ordering, and the dispatch time is guaranteed.",
  "Sign in with your mobile": "Sign in with your mobile number",
  "How do I log in?": "How do I sign in?",
  "Delivery Address": "Delivery address",
  "Check your details": "Check your details.",
  "Tell us your name": "Tell us your name.",
  "Enter your email address": "Enter your email address.",
  "Add your full address": "Add your full address.",
  "Add your city": "Add your city.",
  "Enter a 6-digit pincode": "Enter a 6-digit pincode.",
  "Check the GST number": "Check the GST number.",
  "Verify your mobile number with the OTP": "Verify your mobile number with the OTP.",
  "Signing in opens once SMS OTP is switched on.": "Signing in isn't available right now. Please try again later.",
  "Online payment isn't switched on yet. We'll get in touch on your mobile number to arrange this payment.": "Online payment isn't available right now. We'll get in touch on your mobile number to arrange this payment.",
  "Artwork upload isn't available here yet. We'll contact you about your artwork for order {id}.": "Artwork upload isn't available right now. We'll contact you about your artwork for order {id}.",
  "stand-up pouch": "Stand-up pouch",
  "A Stand-Up pouch with zipper or without zipper": "A stand-up pouch, with or without a zipper.",
  "Two different finishes": "Two different finishes.",
  "(Small , Medium , Large)": "Small, medium and large.",
  "you Order it.": "you order it.",
  // the working days are picked in Admin → Holidays
  "{days} working days (Monday to Saturday) from artwork approval on {date}. If we miss it, you get a full refund - and you keep the pouches.": "{days} working days ({weekdays}) from artwork approval on {date}. If we miss it, you get a full refund - and you keep the pouches.",
  // too long for Google, which cut the end off
  "Pouchwale Mini - Custom printed pouches, dispatched in {days} working days": "Custom printed pouches in {days} working days - Pouchwale Mini",
  "Design your custom-printed stand-up pouch online. Matte or gloss, {minQty} to {maxQty} pouches, instant price, artwork upload, secure payment - dispatched in {days} working days.": "Design custom printed stand-up pouches online. Matte or gloss, {minQty} to {maxQty} pieces, instant price. Dispatched in {days} working days or your money back.",
};
export function goodGrammar<T>(v: T): T {
  if (typeof v === "string") return (GRAMMAR_WHOLE[v.trim()] ?? GRAMMAR.reduce((s, [a, b]) => s.replaceAll(a, b), v as string)) as T;
  // notes to ourselves from before the launch are no part of a policy
  if (Array.isArray(v)) return v.filter(x => x?.title !== "Still to confirm before launch").map(goodGrammar) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, goodGrammar(x)])) as T;
  return v;
}

/** Validates what an admin submits for one section. Unknown fields are dropped. */
export function parseSection(key: ContentKey, input: unknown) {
  const fields = CONTENT[key].fields as Record<string, Field>;
  const shape = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, fieldSchema(f)]));
  return z.object(shape).partial().parse(shortDashes(input)) as Record<string, unknown>;
}

/** The FAQ as first written: saved in Admin without a change, it follows today's questions and answers. */
const FIRST_FAQ = JSON.stringify([
  { question: "What is the minimum order?", answer: "{minQty} pouches. Choose from these quantities: {quantities}. All of them come in any type, finish and size." },
  { question: "How fast do you dispatch?", answer: "Within {days} working days. The clock starts when you approve our print design and stops when your order is handed to the courier with an AWB number." },
  { question: "What if you miss the {days} days?", answer: "You get a full refund of everything you paid - and you still receive your pouches. This does not apply if a delay is caused on your side (the clock restarts) or by events outside our control." },
  { question: "Why might I get more or fewer pouches?", answer: "Every print run varies a little, so each variant will be + or - {tolerance} pouches. If we make fewer, the missing pouches are refunded automatically. If we make more, you pay for the extra pouches before we dispatch." },
  { question: "Do I need artwork before paying?", answer: "No. You upload it after payment: right after paying, or later in Your orders. Our artwork team checks every file and prepares a print design, and we print only after you approve it." },
  { question: "Is the 3D preview exact?", answer: "It is illustrative. Screens cannot promise an exact colour match, and printed shades can differ." },
  { question: "What is the difference between matte and gloss?", answer: "Matte is soft and glare-free. Gloss is bright and shiny." },
  { question: "How do I pay?", answer: "Online with Razorpay. Your price, GST and shipping are shown before you pay." },
  { question: "How do I sign in?", answer: "With your mobile number and a one-time password (OTP). No passwords to remember." },
  { question: "Can I cancel?", answer: "No. Once your order is confirmed it cannot be cancelled, and there is no refund on cancellation." },
].map(q => [q.question, q.answer]));
const firstFaq = (key: string, name: string, v: unknown) => key === "faq" && (name === "title" ? v === "Questions, answered."
  : Array.isArray(v) && JSON.stringify(v.map(q => [q.question, q.answer])) === FIRST_FAQ);

/** Defaults overlaid with whatever stored overrides still match their field (a bad or old value falls back to the default). */
export function mergeContent(stored: Record<string, unknown>): Content {
  const out = defaultContent() as unknown as Record<string, Record<string, unknown>>;
  for (const [key, section] of Object.entries(CONTENT)) {
    const saved = stored[key];
    if (!saved || typeof saved !== "object") continue;
    for (const [name, f] of Object.entries(section.fields as Record<string, Field>)) {
      const v = (saved as Record<string, unknown>)[name];
      if (v === undefined || !fieldSchema(f).safeParse(v).success) continue;
      const words = v === "Your kit is on the list." ? "Thank you - your kit is on the list." : goodGrammar(lateDispatchOnly(eachVariant(printFormats(customerApproves(journeyTold(visitsCounted(heightFirst(inPouches(shortDashes(v))))))))));
      if (!firstFaq(key, name, words)) out[key][name] = words;
    }
  }
  return out as unknown as Content;
}
