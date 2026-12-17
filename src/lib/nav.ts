/** Site map shared by the menu and the footer. The site is three pages: home, order (design + checkout) and account; the policies open in a panel. */

/** Sections of the home page, in page order. Their menu labels are edited in Admin → Website content → Menu labels. */
export const SECTION_IDS = ["products", "sizes", "how", "promise", "faq", "contact"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** [element id, label] pairs for the menu, from the live labels. */
export const sectionsFrom = (labels: Record<SectionId | "cta", string>) => SECTION_IDS.map(id => [id, labels[id]] as const);

export function menuFrom(labels: Record<SectionId | "cta", string>) {
  return [
    {
      title: "Order",
      links: [
        ["/order", labels.cta || "Design your pouch"],
        ["/order#checkout", "Checkout"],
        ["/account", "Orders & tracking"],
      ] as [string, string][],
    },
    {
      title: "Explore",
      links: sectionsFrom(labels).map(([id, label]) => [`/#${id}`, label] as [string, string]),
    },
  ];
}

/** Policies: [?legal= id, label]. They open in the slide-in panel on the current page. */
export const LEGAL = [
  ["privacy", "Privacy policy"],
  ["cookies", "Cookie policy"],
  ["terms", "Terms & conditions"],
] as const;
