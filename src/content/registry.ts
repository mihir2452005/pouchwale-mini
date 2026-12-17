import { image, items, lines, text, textarea, type Section, type SectionValues } from "./fields";

/**
 * Everything on the website that the admin panel can change, section by section, with today's wording as the default.
 * To make another piece of text editable: add a field here, then read it in the component with useContent().
 * Admins only ever override fields; a field added here later simply starts at its default.
 */
export const CONTENT = {
  site: {
    label: "Site, SEO & banner",
    fields: {
      title: text("Browser title (home page)", "Pouchwale Mini — Custom printed pouches, dispatched in 9 working days"),
      description: textarea("Search engine description",
        "Design your custom-printed stand-up pouch online. Matte or gloss, 500 to 2,000 pieces, instant price, artwork upload, secure payment — dispatched in 9 working days."),
      banner: text("Notice bar at the top", "Staging preview — prices, payment, OTP and photos are placeholders.", "Leave empty to hide the bar."),
      footerSlogan: text("Footer slogan", "Leave your mark."),
    },
  },
  brand: {
    label: "Logo",
    fields: {
      logo: image("Logo for white and yellow backgrounds", "/brand/logo-pink.png", "PNG or SVG with a transparent background."),
      logoOnColor: image("Logo for pink, blue and orange backgrounds", "/brand/logo-white.png", "Usually the white version."),
    },
  },
  nav: {
    label: "Menu labels",
    fields: {
      products: text("Pouches", "Pouches"),
      sizes: text("Sizes", "Sizes"),
      how: text("How it works", "How it works"),
      promise: text("9-day promise", "9-day promise"),
      faq: text("Questions", "Questions"),
      contact: text("Contact", "Contact"),
      cta: text("Main button", "Design your pouch"),
    },
  },
  hero: {
    label: "Home: top banner",
    fields: {
      kicker: text("Small label above the headline", "Custom printed stand-up pouches"),
      line1: text("Headline line 1", "Packaging"),
      line2: text("Headline line 2", "that moves"),
      stamp: text("Headline line 3: word in the yellow stamp", "Your"),
      line3: text("Headline line 3: after the stamp", "brand"),
      line4: text("Headline line 4", "forward."),
      copy: textarea("Text under the headline",
        "Design your pouch, get instant pricing and bring your packaging to life. We dispatch in 9 working days — or you get your money back."),
      ctaPrimary: text("Main button", "Create your pouch"),
      ctaSecondary: text("Second button", "Explore products"),
      previewTag: text("Label on the 3D preview", "Illustrative 3D preview"),
      facts: items("Facts on the yellow band", "Fact", { value: text("Number", ""), label: text("Label", "") }, [
        { value: "500", label: "Pieces minimum" },
        { value: "9", label: "Working days to dispatch" },
        { value: "2", label: "Finishes: matte or gloss" },
      ], { help: "Numbers roll in when the page opens, so keep them to digits." }),
    },
  },
  products: {
    label: "Home: pouches",
    fields: {
      heading1: text("Heading line 1", "Two pouches."),
      heading2: text("Heading line 2", "Your artwork."),
      intro: textarea("Intro", "Both stand tall on the shelf. Pick the zipper if your product needs to stay fresh after opening."),
    },
  },
  sizes: {
    label: "Home: sizes",
    fields: {
      eyebrow: text("Small label", "Size comparison"),
      heading1: text("Heading line 1", "Three sizes,"),
      heading2: text("Heading line 2 (yellow)", "side by side."),
      intro: textarea("Intro", "Shown to scale against each other. Pick one to see its measurements."),
      gussetNote: textarea("Note under the measurements",
        "The gusset is the folded base that lets the pouch stand. Fill weight depends on how dense your product is, so check against a pack you already sell."),
      provisionalNote: text("Second note", "Dimensions are provisional until production signs them off.", "Leave empty to hide it."),
    },
  },
  markets: {
    label: "Home: moving product band",
    fields: {
      words: lines("Words in the band", ["Rice", "Grains", "Snacks", "Tea", "Spices", "Dry Fruits", "Pet Food", "Coffee", "Namkeen"]),
    },
  },
  how: {
    label: "Home: how it works",
    fields: {
      eyebrow: text("Small label", "How it works"),
      heading1: text("Heading line 1", "Six steps from idea"),
      heading2: text("Heading line 2 (pink)", "to dispatch."),
      steps: items("Steps", "Step", { title: text("Title", ""), body: textarea("Text", ""), points: lines("Ticks", []) }, [
        { title: "Configure", body: "Pick your pouch, finish, size and quantity — one simple step at a time.", points: ["Stand-Up or Stand-Up + Zipper", "Matte or Gloss", "500, 1,000 or 2,000 pieces"] },
        { title: "Instant price", body: "Your full price appears the moment you choose — calculated on our server, never guessed.", points: ["Price per piece", "GST shown up front", "Shipping included in the breakdown"] },
        { title: "Upload artwork", body: "Upload now or after payment — your call. See it on a 3D pouch right away.", points: ["Templates for every size", "Our team reviews every file", "Upload is not approval"] },
        { title: "Pay securely", body: "Pay with Razorpay. Every payment is verified on our server before your order moves.", points: ["Login with mobile + OTP", "Every rule shown before you pay", "UPI, cards or netbanking"] },
        { title: "9-day clock", body: "The moment our team approves your artwork, your 9-working-day dispatch clock starts.", points: ["Live countdown in your account", "Missed it? Full refund", "You still get your pouches"] },
        { title: "Track & receive", body: "Courier name and AWB number land in your account the day we dispatch.", points: ["Order tracking", "Payment history and invoices", "One-click reorder"] },
      ], { help: "Icons and colours follow the step's position." }),
    },
  },
  promise: {
    label: "Home: 9-day promise",
    fields: {
      eyebrow: text("Small label", "The {days}-day promise"),
      heading1: text("Heading line 1", "Dispatched on time."),
      heading2: text("Heading line 2 (yellow)", "Or your money back."),
      intro: textarea("Intro", "The clock starts when our team approves your artwork and stops when your order leaves with an AWB number."),
      phases: items("Stages of the schedule", "Stage", {
        label: text("Day label", ""), short: text("Short name", ""), title: text("Title", ""), body: textarea("Text", ""),
      }, [
        { label: "Day 0", short: "Approved", title: "Artwork approved", body: "Your payment is in and our team has checked and approved your artwork. That approval starts the clock." },
        { label: "Days 1–6", short: "Production", title: "Printing and pouch making", body: "Your design is printed, finished in matte or gloss, then formed and sealed into stand-up pouches." },
        { label: "Days 7–8", short: "Quality check", title: "Quality check", body: "Pouches from your run are inspected for print, seals and size before anything is packed." },
        { label: "Day {days}", short: "Dispatch", title: "Packed and dispatched", body: "Cartons are sealed and handed to the courier. The clock stops when your order leaves with an AWB number." },
      ], { fixedCount: true, help: "The four stages are tied to the day-by-day animation, so they can be reworded but not added or removed." }),
      rules: items("Promise rules", "Rule", { title: text("Title", ""), body: textarea("Text", "") }, [
        { title: "Missed it? Full refund.", body: "Everything you paid comes back — and your pouches still reach you." },
        { title: "A fair clock", body: "If a change on your side causes a delay, the clock restarts from the new approval." },
        { title: "Honest limits", body: "Events outside our control are not covered. Everything else is on us." },
      ]),
    },
  },
  tolerance: {
    label: "Home: ±quantity rule",
    fields: {
      heading1: text("Heading line 1", "Pay only for"),
      heading2: text("Heading line 2", "what we make."),
      body: textarea("Text", "Every print run varies a little, so each order is ±{tolerance} pieces. If we make fewer, you get the difference back — automatically."),
    },
  },
  faq: {
    label: "Home: questions (FAQ)",
    fields: {
      eyebrow: text("Small label", "Questions"),
      heading1: text("Heading line 1", "Before"),
      heading2: text("Heading line 2 (pink)", "you order."),
      topics: items("Topics", "Topic", { id: text("Code (no spaces)", ""), name: text("Name", "") }, [
        { id: "ordering", name: "Ordering" },
        { id: "artwork", name: "Artwork" },
        { id: "payment", name: "Payment & login" },
        { id: "delivery", name: "Delivery" },
      ]),
      questions: items("Questions", "Question", { q: text("Question", ""), a: textarea("Answer", ""), topic: text("Topic code", "") }, [
        { q: "What is the minimum order?", a: "500 pieces. You can also order 1,000 or 2,000 pieces of any pouch, finish and size.", topic: "ordering" },
        { q: "How fast do you dispatch?", a: "Within 9 working days. The clock starts when our team approves your artwork and stops when your order is handed to the courier with an AWB number.", topic: "delivery" },
        { q: "What if you miss the 9 days?", a: "You get a full refund of everything you paid — and you still receive your pouches. This does not apply if a delay is caused on your side (the clock restarts) or by events outside our control.", topic: "delivery" },
        { q: "Why might I get more or fewer pieces?", a: "Every print run varies a little, so orders are ±200 pieces. If we make fewer, the missing pieces are refunded automatically. If we make more, everything ships together and the extras are billed by payment link after dispatch.", topic: "ordering" },
        { q: "Do I need artwork before paying?", a: "No. You can upload before or after payment. Uploading is not approval — our artwork team checks every file before printing.", topic: "artwork" },
        { q: "Is the 3D preview exact?", a: "It is illustrative. Screens cannot promise an exact colour match, and printed shades can differ slightly.", topic: "artwork" },
        { q: "What is the difference between matte and gloss?", a: "They are different materials with different prices. Matte is soft and glare-free. Gloss is bright and shiny.", topic: "ordering" },
        { q: "How do I pay?", a: "Online with Razorpay — UPI, cards or netbanking. Your order is marked paid only after our server verifies the payment.", topic: "payment" },
        { q: "How do I log in?", a: "With your mobile number and a one-time password (OTP). No passwords to remember.", topic: "payment" },
        { q: "Can I cancel?", a: "Yes, within the cancellation window. The exact rule will be published here before launch.", topic: "ordering" },
      ], { help: "The topic code must match one of the topics above." }),
      emptyTitle: text("When a search finds nothing: title", "No answer for that yet."),
      emptyBody: textarea("When a search finds nothing: text", "Try a different word, or ask us directly — a person from the Mini team gets back to you."),
    },
  },
  contact: {
    label: "Home: contact & call-back form",
    fields: {
      eyebrow: text("Small label", "Contact"),
      heading1: text("Heading line 1", "Talk to"),
      heading2: text("Heading line 2 (yellow)", "a person."),
      intro: textarea("Intro", "A question about an order, your artwork or which pouch to pick? Call, write, or leave your number and we’ll ring you."),
      formTitle: text("Form title", "Rather we call you?"),
      formIntro: textarea("Form intro", "Leave your number and someone from the Mini team will ring you."),
      topics: lines("Choices for “What’s it about?”", ["A new order", "An order I’ve placed", "My artwork", "Something else"]),
      submit: text("Form button", "Ring me"),
      doneTitle: text("After sending: title", "Got it."),
      doneBody: textarea("After sending: text", "We have your number. Someone from the Mini team will ring you soon."),
    },
  },
  finalCta: {
    label: "Home: closing call to action",
    fields: {
      heading1: text("Heading line 1", "Your shelf moment"),
      heading2: text("Heading line 2", "starts here."),
      intro: textarea("Intro", "Configure your pouch in a few minutes — no sales call needed."),
      button: text("Button", "Design your pouch"),
      link: text("Link", "Compare the sizes"),
    },
  },
  checkout: {
    label: "Checkout",
    fields: {
      intro: textarea("Intro", "Three short steps. Your order moves only after the payment is verified on our server."),
      ackShade: textarea("Confirmation 1: colours", "Screen colours and the 3D preview are illustrative. The printed shade can differ slightly."),
      ackTolerance: textarea("Confirmation 2: quantity", "My order is ±{tolerance} pieces. Missing pieces are refunded automatically."),
      ackExtras: textarea("Confirmation 3: extra pieces", "Extra pieces ship with my order. I get a payment link for them after dispatch."),
      ackCancellation: textarea("Confirmation 4: cancellation", "I have read the cancellation rule."),
    },
  },
  privacy: {
    label: "Policy: privacy",
    fields: {
      title: text("Title", "Privacy policy"),
      intro: textarea("Intro", "What we collect, why we need it and how you stay in control — written for people, not lawyers."),
      sections: items("Sections", "Section", { title: text("Heading", ""), body: textarea("Text", "") }, [
        { title: "Who looks after your data", body: "{company}, {address}, runs Pouchwale Mini and looks after the information you share here." },
        { title: "What we collect", body: "- Your mobile number, to log you in with a one-time password.\n- Your name, delivery address and pincode, to deliver your order.\n- The artwork files you upload and the details of your orders.\n- What you type into the call-back form on our home page." },
        { title: "Payments", body: "Payments are handled by Razorpay. We never see or store your card, UPI or bank details." },
        { title: "How we use it", body: "To make and deliver your pouches, send order updates and ring you back when you ask us to. Nothing else." },
        { title: "Who we share it with", body: "Only the partners who help us deliver: our courier for shipping and our payment provider for payments. Your information is never sold." },
        { title: "Your choices", body: "You can ask to see, correct or delete the information we hold about you by writing to {email}." },
        { title: "Cookies and storage", body: "See our [cookie policy](?legal=cookies)." },
        { title: "Still to confirm before launch", body: "The grievance officer’s name and contact, data retention periods and the governing courts." },
      ]),
    },
  },
  cookies: {
    label: "Policy: cookies",
    fields: {
      title: text("Title", "Cookie policy"),
      intro: textarea("Intro", "Short version: no advertising or tracking cookies. We only keep what makes the shop work."),
      sections: items("Sections", "Section", { title: text("Heading", ""), body: textarea("Text", "") }, [
        { title: "What we store in your browser", body: "- Your cart, so it is still there when you come back.\n- Your recent orders on this device, for quick tracking.\n- A note that you have watched the intro film, so it does not play again.\n- A random visit number that lasts until you close the tab, so we can count visits without knowing who you are." },
        { title: "Where it lives", body: "These are kept in your browser’s storage on your device. Clearing your browser data removes them." },
        { title: "What we don’t use", body: "No advertising cookies and no third-party tracking. Our visit counts stay on our own server and never include your name, number or address." },
        { title: "If this changes", body: "If we add other analytics or login sessions, we will list them here first and ask for your consent where the law requires it." },
      ]),
    },
  },
  terms: {
    label: "Policy: terms & conditions",
    fields: {
      title: text("Title", "Terms & conditions"),
      intro: textarea("Intro", "The rules for ordering on Pouchwale Mini, in plain words. Bulk and made-to-order PouchWale orders are quoted separately and carry their own terms."),
      sections: items("Sections", "Section", { title: text("Heading", ""), body: textarea("Text", "") }, [
        { title: "Who you are buying from", body: "Pouchwale Mini is run by {company}, {address}. Questions: {email} or {phone}." },
        { title: "Orders and quantities", body: "You can order {quantities} pieces of any pouch, finish and size.\n\nEvery print run varies a little, so orders are ±{tolerance} pieces. If we make fewer, the missing pieces are refunded automatically. If we make more, everything ships together and the extras are billed by payment link after dispatch." },
        { title: "Prices and payment", body: "Your price, GST and shipping are shown before you pay. Payment is taken online through Razorpay, and an order counts as paid only after our server verifies the payment." },
        { title: "Your artwork", body: "You can upload artwork before or after payment. Uploading is not approval: our artwork team checks every file before printing.\n\nThe words on your pouch are yours to check — spelling, claims and any information your product is required to carry.\n\nThe 3D preview is illustrative. Screens cannot promise an exact colour match, and printed shades can differ slightly." },
        { title: "The {days}-day dispatch promise", body: "We dispatch within {days} working days. The clock starts when our team approves your artwork and stops when your order is handed to the courier with an AWB number.\n\nIf we miss it, you get a full refund of everything you paid — and you still receive your pouches. This does not apply if a delay is caused on your side (the clock restarts) or by events outside our control." },
        { title: "Cancellations", body: "You can cancel within the cancellation window. The exact window will be published here before launch." },
        { title: "Still to confirm before launch", body: "Claims windows for print defects and transit damage, the governing courts, and the grievance contact. See the [questions on the home page](/#faq) for today’s answers." },
      ]),
    },
  },
} satisfies Record<string, Section>;

export type ContentKey = keyof typeof CONTENT;
export type Content = { [K in ContentKey]: SectionValues<(typeof CONTENT)[K]> };

/** The website text exactly as written in code, before any admin edits. */
export function defaultContent(): Content {
  const out = {} as Record<string, Record<string, unknown>>;
  for (const [key, section] of Object.entries(CONTENT)) {
    out[key] = Object.fromEntries(Object.entries(section.fields).map(([f, def]) => [f, structuredClone(def.default)]));
  }
  return out as Content;
}
