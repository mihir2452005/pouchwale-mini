import "server-only";
import { getDb, schema } from "./db";
import type { Admin } from "./auth";

/** Every change made in the admin panel is written here (who, what, before and after). */
export async function audit(actor: Pick<Admin, "id" | "email"> | null, action: string, target?: string, before?: unknown, after?: unknown) {
  await getDb().insert(schema.auditLog).values({
    actorId: actor?.id ?? null, actorEmail: actor?.email ?? null, action, target: target ?? null,
    before: before === undefined ? null : (before as object), after: after === undefined ? null : (after as object),
  });
}
