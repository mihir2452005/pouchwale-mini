/**
 * Permission catalog: code declares what exists, the admin panel decides who gets it.
 * A new admin screen or button = one new line here; then grant it to roles from Admin → Users & roles.
 */
export const PERMISSIONS = {
  "dashboard.view": { module: "Dashboard", label: "See the dashboard and analytics" },
  "orders.view": { module: "Orders", label: "See orders" },
  "orders.update": { module: "Orders", label: "Change order status, courier and notes" },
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
  "updates.manage": { module: "Admin", label: "Set up WhatsApp messages to customers and to the team: keys, who gets them, when, and the templates" },
} as const;

export type Permission = keyof typeof PERMISSIONS;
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

/** Roles created on first start. Admins can edit them, add new ones or delete them afterwards. */
export const DEFAULT_ROLES: { name: string; description: string; permissions: Permission[] }[] = [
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
