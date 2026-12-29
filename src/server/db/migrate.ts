import { readFileSync } from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getPool, schema } from "./index";
import { ACCOUNTANT_ROLE, ARTWORK_ROLE, DEFAULT_ROLES, PO_ROLE, PRODUCTION_ROLES, STAGE_PERMS } from "../permissions";
import { log } from "../errors";

/** The migrator skips, without a word, a migration dated before the last one it ran: refuse to start instead. */
function checkJournal() {
  const { entries } = JSON.parse(readFileSync(path.join(process.cwd(), "drizzle", "meta", "_journal.json"), "utf8")) as { entries: { tag: string; when: number }[] };
  const bad = entries.find((e, i) => i > 0 && e.when <= entries[i - 1].when);
  if (bad) throw new Error(`Migration ${bad.tag} has an earlier "when" than the one before it, so it would be skipped. Raise it in drizzle/meta/_journal.json.`);
}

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
      checkJournal();
      await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
      const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.roles);
      if (count === 0) {
        await db.insert(schema.roles).values(DEFAULT_ROLES.map(r => ({ name: r.name, description: r.description, permissions: r.permissions })));
        log("info", "seeded default roles", { roles: DEFAULT_ROLES.map(r => r.name) });
      }
      // these roles came later: added once to sites that already had roles, and never again if they are deleted
      for (const [key, role] of [["artwork_role_added", ARTWORK_ROLE], ["po_role_added", PO_ROLE], ["accountant_role_added", ACCOUNTANT_ROLE]] as const) {
        const [first] = await db.insert(schema.settings).values({ key, value: true }).onConflictDoNothing().returning({ key: schema.settings.key });
        if (first) await db.insert(schema.roles).values(role).onConflictDoNothing();
        // a manager can see the invoices, but not approve them
        if (first && role === ACCOUNTANT_ROLE) await db.update(schema.roles).set({ permissions: sql`array_append(${schema.roles.permissions}, 'invoices.view')` }).where(sql`${schema.roles.name} = 'Manager' and not 'invoices.view' = any(${schema.roles.permissions})`);
      }
      const [fresh] = await db.insert(schema.settings).values({ key: "production_roles_added", value: true }).onConflictDoNothing().returning({ key: schema.settings.key });
      if (fresh) {
        await db.insert(schema.roles).values(PRODUCTION_ROLES).onConflictDoNothing();
        // the Manager role has everything but the admin settings, so it gets the new screens too
        const [manager] = await db.select({ id: schema.roles.id, permissions: schema.roles.permissions }).from(schema.roles).where(eq(schema.roles.name, "Manager")).limit(1);
        if (manager) await db.update(schema.roles).set({ permissions: [...new Set([...manager.permissions, "artwork.design", ...STAGE_PERMS])] }).where(eq(schema.roles.id, manager.id));
      }
      log("info", "database ready");
    } finally {
      await db.execute(sql`select pg_advisory_unlock(727001)`);
    }
  } finally {
    client.release();
  }
}
