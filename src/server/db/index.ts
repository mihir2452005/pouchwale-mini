import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * One connection pool per server process (kept on globalThis so dev reloads don't open new pools).
 * The app itself holds no state: anything shared lives in Postgres, so it can run as several instances.
 */
type Db = NodePgDatabase<typeof schema>;
const g = globalThis as unknown as { __pwmPool?: Pool; __pwmDb?: Db };

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL);
}

export function getPool() {
  if (!g.__pwmPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    g.__pwmPool = new Pool({
      connectionString: url,
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Render's external URLs need TLS; its internal URL and a local database do not.
      ssl: local || process.env.DATABASE_SSL === "false" || !/\.render\.com/.test(url) ? undefined : { rejectUnauthorized: false },
    });
    g.__pwmPool.on("error", err => console.error(JSON.stringify({ level: "error", msg: "pg pool error", err: err.message })));
  }
  return g.__pwmPool;
}

export function getDb(): Db {
  return (g.__pwmDb ??= drizzle(getPool(), { schema }));
}

export { schema };
