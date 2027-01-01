/**
 * Permission catalog: code declares what exists, the admin panel decides who gets it.
 * A new admin screen or button = one new line here; then grant it to roles from Admin → Users & roles.
 */
export const PERMISSIONS = {
  "dashboard.view": { module: "Dashboard", label: "See the dashboard and analytics" },
  "orders.view": { module: "Orders", label: "See orders" },
  "orders.update": { module: "Orders", label: "Change order status, courier and notes" },
  "artwork.manage": { module: "Artwork", label: "Check customers' artwork: see it, download it, send it to the designer or ask for a new file (no prices, phone or address)" },
  "artwork.design": { module: "Artwork", label: "Designer: see artwork to redraw and upload the company-format version for the customer to approve (no prices, phone or address)" },
  "po.manage": { module: "Purchase orders", label: "See, correct and print production orders, and enter the PO number of older orders (no prices, phone or address)" },
  "production.printing": { module: "Production", label: "Printing: see approved jobs and mark them done" },
  "production.lamination": { module: "Production", label: "Lamination: see jobs done in Printing and mark them done" },
  "production.slitting": { module: "Production", label: "Slitting: see jobs done in Lamination and mark them done" },
  "production.pouching": { module: "Production", label: "Pouching: see jobs done in Slitting and mark them done" },
  "production.dispatch": { module: "Production", label: "Dispatch: see jobs done in Pouching with the delivery address and phone number, enter courier and AWB, print the approved invoice, and mark them done" },
  "invoices.view": { module: "Invoices", label: "See invoices and credit notes, download them and the monthly GST Excel file" },
  "invoices.approve": { module: "Invoices", label: "Accountant: correct, approve and send invoices, send them back, and make credit notes" },
  "invoices.setup": { module: "Invoices", label: "Change what is printed on invoices: company GSTIN, HSN code, numbers, bank details and terms, and the login of the government e-invoice portal" },
  "customers.view": { module: "Customers", label: "See customers and their details" },
  "customers.update": { module: "Customers", label: "Edit customer notes and details" },
  "leads.view": { module: "Enquiries", label: "See sample kit requests and call-backs" },
  "leads.update": { module: "Enquiries", label: "Change enquiry status and notes" },
  "export.download": { module: "Exports", label: "Download Excel files" },
  "content.edit": { module: "Website", label: "Edit website text, product names and policies" },
  "media.manage": { module: "Website", label: "Upload the logo and images" },
  "catalog.edit": { module: "Shop", label: "Edit the price list, GST and shipping" },
  "live.publish": { module: "Website", label: "Send the published words, logo and prices to the live website" },
  "users.manage": { module: "Admin", label: "Add admins, change roles and permissions" },
  "apikeys.manage": { module: "Admin", label: "Create and revoke API keys" },
  "integrations.manage": { module: "Admin", label: "Set up payments (Razorpay) and phone OTP (2Factor, MSG91, Fast2SMS or miniOrange) keys" },
  "audit.view": { module: "Admin", label: "See the audit log" },
  "updates.manage": { module: "Admin", label: "Set up customer WhatsApp updates: keys, which moments send one, and the templates" },
} as const;

export type Permission = keyof typeof PERMISSIONS;
/** Who may decide on artwork: the artwork manager, and anyone who may change orders. */
export const ARTWORK_PERMS: readonly Permission[] = ["artwork.manage", "orders.update"];
/** Who may upload the company-format version: the designer, and those who send the artwork to them. */
export const DESIGN_PERMS: readonly Permission[] = ["artwork.design", ...ARTWORK_PERMS];
export const STAGE_PERMS: readonly Permission[] = ["production.printing", "production.lamination", "production.slitting", "production.pouching", "production.dispatch"];
/**
 * A login the superadmins look after: someone who only checks artwork has no "Your account" page. A superadmin gives
 * them their password (and resets it), so they are never asked to choose one or to set up two-step login themselves.
 */
export const managedLogin = (a: { isSuperadmin: boolean; permissions: readonly string[] }) =>
  !a.isSuperadmin && a.permissions.length > 0 && a.permissions.every(p => p === "artwork.manage");
/** A change that is made on a screen someone must also be able to see: ticking the key ticks the other one too. */
const NEEDS_TOO: Partial<Record<string, Permission>> = {
  "orders.update": "orders.view", "customers.update": "customers.view", "leads.update": "leads.view", "invoices.approve": "invoices.view",
};
/** The ticks after some are switched on or off, in the order of the list above. */
export function withTicks(now: readonly string[], keys: readonly string[], on: boolean): Permission[] {
  const next = new Set(now);
  for (const k of keys) { if (on) next.add(k); else next.delete(k); }
  for (const [k, need] of Object.entries(NEEDS_TOO)) if (need && keys.includes(on ? k : need) && next.has(k) && !next.has(need)) { if (on) next.add(need); else next.delete(k); }
  return ALL_PERMISSIONS.filter(p => next.has(p));
}
/** What a login may do: everything for a superadmin, else the person's own access if they have one, else their role's. */
export const accessOf = (u: { isSuperadmin: boolean; permissions: string[] | null }, role: { permissions: string[] } | null | undefined): Permission[] =>
  u.isSuperadmin ? ALL_PERMISSIONS : (u.permissions ?? role?.permissions ?? []).filter(isPermission);
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isPermission = (p: string): p is Permission => p in PERMISSIONS;

/** Read-only scopes an API key can carry (for other apps and pages that show Pouchwale Mini data). */
export const API_SCOPES = {
  "catalog:read": "Products, sizes, finishes and prices",
  "orders:read": "Orders",
  "customers:read": "Customers",
  "leads:read": "Sample kit requests and call-backs",
  "analytics:read": "Dashboard figures",
} as const;
export type ApiScope = keyof typeof API_SCOPES;
/** A key works this long; then a new one is made (and anyone who left the team loses access by then at the latest). */
export const API_KEY_DAYS = 90;

export const ALL_SCOPES = Object.keys(API_SCOPES) as ApiScope[];
/** What an admin must be able to see to give a key this scope (catalog is public anyway). */
export const SCOPE_NEEDS: Record<ApiScope, Permission | null> = {
  "catalog:read": null,
  "orders:read": "orders.view",
  "customers:read": "customers.view",
  "leads:read": "leads.view",
  "analytics:read": "dashboard.view",
};

type NewRole = { name: string; description: string; permissions: Permission[] };
/** Added once to sites that were already running when it was made (see migrate.ts). */
export const ARTWORK_ROLE: NewRole = {
  name: "Artwork manager",
  description: "Checks customers' artwork: sends it to the designer or asks for a new file. No prices, payments, phone numbers or addresses.",
  permissions: ["artwork.manage"],
};

export const PO_ROLE: NewRole = {
  name: "PO manager",
  description: "Makes the PO for each order and enters its number. No prices, payments, phone numbers or addresses.",
  permissions: ["po.manage"],
};

/** The designer and one role for each production stage: added once to sites that were already running (see migrate.ts). */
export const PRODUCTION_ROLES: NewRole[] = [
  { name: "Designer", description: "Redraws artwork in the company format and sends it to the customer to approve. No prices, payments, phone numbers or addresses.", permissions: ["artwork.design"] },
  { name: "Printing", description: "Sees approved jobs and marks them done.", permissions: ["production.printing"] },
  { name: "Lamination", description: "Sees jobs done in Printing and marks them done.", permissions: ["production.lamination"] },
  { name: "Slitting", description: "Sees jobs done in Lamination and marks them done.", permissions: ["production.slitting"] },
  { name: "Pouching", description: "Sees jobs done in Slitting and marks them done.", permissions: ["production.pouching"] },
  { name: "Dispatch", description: "Sees jobs done in Pouching with the delivery address and phone number, and marks them done with courier and AWB number.", permissions: ["production.dispatch"] },
];

/** Sees only Invoices. Added once to sites that were already running (see migrate.ts). */
export const ACCOUNTANT_ROLE: NewRole = {
  name: "Accountant",
  description: "Checks and approves GST invoices, which then go to the customer, makes credit notes and downloads the monthly GST file.",
  permissions: ["invoices.view", "invoices.approve", "invoices.setup"],
};
/** Left out of the Manager role: only the accountant (or a superadmin) approves invoices. */
const ACCOUNTANT_ONLY: readonly Permission[] = ["invoices.approve", "invoices.setup"];

/** Roles created on first start. Admins can edit them, add new ones or delete them afterwards. */
export const DEFAULT_ROLES: NewRole[] = [
  ARTWORK_ROLE,
  PO_ROLE,
  ...PRODUCTION_ROLES,
  ACCOUNTANT_ROLE,
  {
    name: "Manager",
    description: "Everything except approving invoices, managing admins, API keys, payment/OTP keys, WhatsApp update settings and publishing to the live website.",
    permissions: ALL_PERMISSIONS.filter(p => p !== "users.manage" && p !== "apikeys.manage" && p !== "integrations.manage" && p !== "updates.manage" && p !== "live.publish" && !ACCOUNTANT_ONLY.includes(p)),
  },
  {
    name: "Sales",
    description: "Orders, customers and sample kit requests, with Excel downloads.",
    permissions: ["dashboard.view", "orders.view", "orders.update", "customers.view", "customers.update", "leads.view", "leads.update", "export.download"],
  },
  {
    name: "Content editor",
    description: "Website text, logo and the price list. No customer data.",
    permissions: ["content.edit", "media.manage", "catalog.edit"],
  },
];
