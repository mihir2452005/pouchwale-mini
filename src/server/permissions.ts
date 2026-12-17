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
  "leads.view": { module: "Enquiries", label: "See call-back requests" },
  "leads.update": { module: "Enquiries", label: "Change enquiry status and notes" },
  "export.download": { module: "Exports", label: "Download Excel files" },
  "content.edit": { module: "Website", label: "Edit website text, FAQ and policies" },
  "catalog.edit": { module: "Website", label: "Edit products, sizes, prices and company details" },
  "media.manage": { module: "Website", label: "Upload logo and images" },
  "users.manage": { module: "Admin", label: "Add admins, change roles and permissions" },
  "apikeys.manage": { module: "Admin", label: "Create and revoke API keys" },
  "audit.view": { module: "Admin", label: "See the audit log" },
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isPermission = (p: string): p is Permission => p in PERMISSIONS;

/** Read-only scopes an API key can carry (for other apps and pages that show Pouchwale Mini data). */
export const API_SCOPES = {
  "catalog:read": "Products, sizes, finishes and prices",
  "content:read": "Website text",
  "orders:read": "Orders",
  "customers:read": "Customers",
  "leads:read": "Call-back requests",
  "analytics:read": "Dashboard figures",
} as const;
export type ApiScope = keyof typeof API_SCOPES;
export const ALL_SCOPES = Object.keys(API_SCOPES) as ApiScope[];

/** Roles created on first start. Admins can edit them, add new ones or delete them afterwards. */
export const DEFAULT_ROLES: { name: string; description: string; permissions: Permission[] }[] = [
  {
    name: "Manager",
    description: "Everything except managing admins and API keys.",
    permissions: ALL_PERMISSIONS.filter(p => p !== "users.manage" && p !== "apikeys.manage"),
  },
  {
    name: "Sales",
    description: "Orders, customers and call-backs, with Excel downloads.",
    permissions: ["dashboard.view", "orders.view", "orders.update", "customers.view", "customers.update", "leads.view", "leads.update", "export.download"],
  },
  {
    name: "Content editor",
    description: "Website text, products, prices and images. No customer data.",
    permissions: ["content.edit", "catalog.edit", "media.manage"],
  },
];
