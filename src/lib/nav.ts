/** Site map shared by the menu and the footer. The site is three pages: home, order (design + checkout) and account; the policies open in a panel. */

/** Sections of the home page, in page order: [element id, label]. */
export const SECTIONS = [
  ["products", "Pouches"],
  ["sizes", "Sizes"],
  ["how", "How it works"],
  ["promise", "9-day promise"],
  ["faq", "Questions"],
  ["contact", "Contact"],
] as const;

export const MENU = [
  {
    title: "Order",
    links: [
      ["/order", "Design your pouch"],
      ["/order#checkout", "Checkout"],
      ["/account", "Orders & tracking"],
    ],
  },
  {
    title: "Explore",
    links: SECTIONS.map(([id, label]) => [`/#${id}`, label] as const),
  },
] as const;

/** Policies: [?legal= id, label]. They open in the slide-in panel on the current page. */
export const LEGAL = [
  ["privacy", "Privacy policy"],
  ["cookies", "Cookie policy"],
  ["terms", "Terms & conditions"],
] as const;
