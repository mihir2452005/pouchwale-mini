import "server-only";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";

/** Whether the first admin still has to be created (the setup page works only then). */
export async function needsSetup() {
  if (!hasDatabase()) return false;
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.adminUsers);
  return n === 0;
}
