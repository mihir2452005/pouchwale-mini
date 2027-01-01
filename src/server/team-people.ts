import "server-only";
import { eq } from "drizzle-orm";
import { STAGES, stagePerm, type Stage } from "@/lib/production";
import { getDb, schema } from "./db";
import { getEmailConfig, type MailEvent } from "./integrations";

/**
 * Who is emailed without being ticked in Admin → Team emails: the logins that work at a production stage. A manager,
 * who can press Done everywhere, is not one of them: a tick for "Production steps" gives them these emails.
 */
export async function stageLogins(): Promise<Record<Stage, { id: string; name: string; email: string }[]>> {
  const a = schema.adminUsers;
  const rows = await getDb().select({ id: a.id, name: a.name, email: a.email, isSuperadmin: a.isSuperadmin, permissions: schema.roles.permissions })
    .from(a).leftJoin(schema.roles, eq(schema.roles.id, a.roleId)).where(eq(a.enabled, true)).orderBy(a.name);
  const factory = rows.filter(x => !x.isSuperadmin && !x.permissions?.includes("orders.update"));
  return Object.fromEntries(STAGES.map(s => [s, factory.filter(x => x.permissions?.includes(stagePerm(s))).map(({ id, name, email }) => ({ id, name, email }))])) as Record<Stage, { id: string; name: string; email: string }[]>;
}

export const stageTeam = async (...stages: Stage[]) => { const all = await stageLogins(); return stages.flatMap(s => all[s].map(x => x.email)); };

/** The addresses ticked for a kind of email. */
export const tickedFor = async (event: MailEvent) => (await getEmailConfig({ event }))?.to ?? [];
