import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getPool, schema } from "./index";
import { ARTWORK_ROLE, DEFAULT_ROLES, PO_ROLE } from "../permissions";
import { log } from "../errors";

/**
 * Runs on every server start (src/instrumentation.ts): applies new migrations from /drizzle, then creates the
 * default roles the first time. A Postgres advisory lock makes it safe when several instances start together.
 * The lock belongs to one database connection, so the lock, the migrations and the unlock all use the same one
 * (on a pool they could each get a different connection, and the unlock would silently do nothing).
 */
export async function migrateAndSeed() {
  const client = await getPool().connect();
  try {
    const db = drizzle(client, { schema });
    await db.execute(sql`select pg_advisory_lock(727001)`);
    try {
      await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
      const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.roles);
      if (count === 0) {
        await db.insert(schema.roles).values(DEFAULT_ROLES.map(r => ({ name: r.name, description: r.description, permissions: r.permissions })));
        log("info", "seeded default roles", { roles: DEFAULT_ROLES.map(r => r.name) });
      }
      // these roles came later: added once to sites that already had roles, and never again if they are deleted
      for (const [key, role] of [["artwork_role_added", ARTWORK_ROLE], ["po_role_added", PO_ROLE]] as const) {
        const [first] = await db.insert(schema.settings).values({ key, value: true }).onConflictDoNothing().returning({ key: schema.settings.key });
        if (first) await db.insert(schema.roles).values(role).onConflictDoNothing();
      }
      log("info", "database ready");
    } finally {
      await db.execute(sql`select pg_advisory_unlock(727001)`);
    }
  } finally {
    client.release();
  }
}
