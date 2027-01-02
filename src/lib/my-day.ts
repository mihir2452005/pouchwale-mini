import type { Permission } from "@/server/permissions";

/**
 * The daily work My day counts (src/server/my-day.ts). Someone sees the work their access lets them do, whatever their
 * role is called. Shared by the menu, the screen and the server.
 */
export const WORK = {
  artwork: { label: "Check artwork", one: "order", many: "orders", perm: "artwork.manage", href: "/admin/artwork", late: "Late after 1 working day" },
  design: { label: "Design", one: "design", many: "designs", perm: "artwork.design", href: "/admin/artwork?tab=designer", late: "Late after 2 working days" },
  po: { label: "Production orders", one: "PO", many: "POs", perm: "po.manage", href: "/admin/purchase-orders", late: "" },
  printing: { label: "Printing", one: "job", many: "jobs", perm: "production.printing", href: "/admin/production/printing", late: "Past the dispatch date" },
  lamination: { label: "Lamination", one: "job", many: "jobs", perm: "production.lamination", href: "/admin/production/lamination", late: "Past the dispatch date" },
  slitting: { label: "Slitting", one: "job", many: "jobs", perm: "production.slitting", href: "/admin/production/slitting", late: "Past the dispatch date" },
  pouching: { label: "Pouching", one: "job", many: "jobs", perm: "production.pouching", href: "/admin/production/pouching", late: "Past the dispatch date" },
  dispatch: { label: "Dispatch", one: "job", many: "jobs", perm: "production.dispatch", href: "/admin/production/dispatch", late: "Past the dispatch date" },
  invoices: { label: "Invoices", one: "invoice", many: "invoices", perm: "invoices.approve", href: "/admin/invoices", late: "Late after 1 working day" },
  enquiries: { label: "Sample kits and enquiries", one: "request", many: "requests", perm: "leads.update", href: "/admin/enquiries?status=new", late: "Late after 1 working day" },
} as const satisfies Record<string, { label: string; one: string; many: string; perm: Permission; href: string; late: string }>;
export type WorkId = keyof typeof WORK;
export const WORK_IDS = Object.keys(WORK) as WorkId[];
export const WORK_PERMS: readonly Permission[] = WORK_IDS.map(id => WORK[id].perm);
/** The work of someone with these permissions, in the order an order goes through it. */
export const workOf = (permissions: readonly string[]) => WORK_IDS.filter(id => permissions.includes(WORK[id].perm));

/** How many a day; 0 = no target. Design: for each designer. Everything else: for the whole team of that work. */
export type Targets = Record<WorkId, number>;
export const NO_TARGETS = Object.fromEntries(WORK_IDS.map(id => [id, 0])) as Targets;

export type Did = { action: string; key: string; actor: string | null; before?: string | null; after?: string | null };
/** What counts as done today, oldest entry first. One order or job counts once, for whoever finished it; taken back = not done. */
export function doneToday(log: readonly Did[]): Record<WorkId, Map<string, string | null>> {
  const done = Object.fromEntries(WORK_IDS.map(id => [id, new Map()])) as Record<WorkId, Map<string, string | null>>;
  const put = (id: WorkId, d: Did) => { done[id].delete(d.key); done[id].set(d.key, d.actor); };
  for (const d of log) {
    if (d.action === "artwork.to_designer" || d.action === "order.artwork_changes") put("artwork", d);
    else if (d.action === "artwork.design_sent") put("design", d);
    else if (d.action === "invoice.approve" || d.action === "invoice.upload") put("invoices", d);
    else if (d.action === "lead.update") {
      if (d.after === "new") done.enquiries.delete(d.key);
      else if (d.before === "new") put("enquiries", d);
    } else if (d.action.startsWith("stage.")) put(d.action.slice(6) as WorkId, d);
    else if (d.action.startsWith("undo.")) done[d.action.slice(5) as WorkId].delete(d.key);
  }
  return done;
}
