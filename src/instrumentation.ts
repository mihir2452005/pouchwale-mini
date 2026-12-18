/**
 * Runs once when the server starts. Brings the database up to date before any request is served.
 * Skipped while building (no database needed for `next build`) and in the edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL) {
    // the live site: no database on purpose; words, logo and prices come from the replica (see src/server/live.ts)
    if (process.env.LIVE_SOURCE_URL) {
      console.log(JSON.stringify({ level: "info", msg: "live site mode: content from the replica", source: process.env.LIVE_SOURCE_URL }));
      return;
    }
    // any other server without a database would silently lose orders: refuse to start
    if (process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set. Add it in the hosting environment settings.");
    console.error(JSON.stringify({ level: "error", msg: "DATABASE_URL is not set: the shop runs on built-in defaults and nothing is saved" }));
    return;
  }
  const { migrateAndSeed } = await import("./server/db/migrate");
  await migrateAndSeed();
}
