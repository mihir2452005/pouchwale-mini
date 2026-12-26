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

/**
 * TLS to the database. None for a local database, Render's internal address (a host name without dots) or
 * DATABASE_SSL=false; the URL's own sslmode when it has one; Render's external URLs encrypted as before. Any other
 * host (a new database provider) gets TLS with the server's certificate checked, so nobody in between can pose as
 * the database. DATABASE_SSL=no-verify encrypts without checking, for a provider whose certificate can't be checked.
 */
function sslFor(url: string, local: boolean) {
  if (local || process.env.DATABASE_SSL === "false") return undefined;
  let host = "";
  try { host = new URL(url).hostname; } catch { return undefined; }
  if (!host.includes(".")) return undefined;
  if (/[?&]sslmode=/.test(url)) return undefined;
  if (process.env.DATABASE_SSL === "no-verify" || /\.render\.com$/.test(host)) return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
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
      // also how long a query may wait for its turn in a rush: too short, and a payment check fails while the pool is only busy
      connectionTimeoutMillis: 15_000,
      ssl: sslFor(url, local),
    });
    g.__pwmPool.on("error", err => console.error(JSON.stringify({ level: "error", msg: "pg pool error", err: err.message })));
  }
  return g.__pwmPool;
}

export function getDb(): Db {
  return (g.__pwmDb ??= drizzle(getPool(), { schema }));
}

export { schema };
