/**
 * Permission catalog: code declares what exists, the admin panel decides who gets it.
 * A new admin screen or button = one new line here; then grant it to roles from Admin → Users & roles.
 */
export const PERMISSIONS = {
  "dashboard.view": { module: "Dashboard", label: "See the dashboard and analytics" },
  "orders.view": { module: "Orders", label: "See orders" },
  "orders.update": { module: "Orders", label: "Change order status, courier and notes" },
  "artwork.manage": { module: "Artwork", label: "Check customers' artwork: see it, download it, approve it or ask for changes (no prices, phone or address)" },
  "po.manage": { module: "Purchase orders", label: "See orders with their item codes and enter the PO number (no prices, phone or address)" },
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
  "integrations.manage": { module: "Admin", label: "Set up payments (Razorpay) and phone OTP (MSG91, Fast2SMS or miniOrange) keys" },
  "audit.view": { module: "Admin", label: "See the audit log" },
  "updates.manage": { module: "Admin", label: "Set up customer WhatsApp updates: keys, which moments send one, and the templates" },
} as const;

export type Permission = keyof typeof PERMISSIONS;
/** Who may decide on artwork: the artwork manager, and anyone who may change orders. */
export const ARTWORK_PERMS: readonly Permission[] = ["artwork.manage", "orders.update"];
/**
 * A login the superadmins look after: someone who only checks artwork has no "Your account" page. A superadmin gives
 * them their password (and resets it), so they are never asked to choose one or to set up two-step login themselves.
 */
export const managedLogin = (a: { isSuperadmin: boolean; permissions: readonly string[] }) =>
  !a.isSuperadmin && a.permissions.length > 0 && a.permissions.every(p => p === "artwork.manage");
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
  description: "Checks customers' artwork: approves it or asks for changes. No prices, payments, phone numbers or addresses.",
  permissions: ["artwork.manage"],
};

export const PO_ROLE: NewRole = {
  name: "PO manager",
  description: "Makes the PO for each order and enters its number. No prices, payments, phone numbers or addresses.",
  permissions: ["po.manage"],
};

/** Roles created on first start. Admins can edit them, add new ones or delete them afterwards. */
export const DEFAULT_ROLES: NewRole[] = [
  ARTWORK_ROLE,
  PO_ROLE,
  {
    name: "Manager",
    description: "Everything except managing admins, API keys, payment/OTP keys, WhatsApp update settings and publishing to the live website.",
    permissions: ALL_PERMISSIONS.filter(p => p !== "users.manage" && p !== "apikeys.manage" && p !== "integrations.manage" && p !== "updates.manage" && p !== "live.publish"),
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
