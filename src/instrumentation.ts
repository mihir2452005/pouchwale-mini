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
      // without the shared secret the bridge to v1 is off, and orders, OTP and sample kits could not be saved
      if ((process.env.LIVE_REFRESH_SECRET?.trim().length ?? 0) < 32 && process.env.NODE_ENV === "production") {
        throw new Error("LIVE_SOURCE_URL is set but LIVE_REFRESH_SECRET is missing or shorter than 32 characters. Set the same secret as on v1, then restart.");
      }
      // without BRIDGE_SECRET the shop actions (OTP, orders, payments, sample kits) can't reach v1
      const { bridgeSecretProblem } = await import("./server/bridge");
      const problem = bridgeSecretProblem();
      if (problem) console.error(JSON.stringify({ level: "error", msg: `bridge to v1 is off: ${problem}. Set the same BRIDGE_SECRET as on v1, then restart.` }));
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
  if (process.env.LIVE_SITE_URL) {
    const { bridgeSecretProblem } = await import("./server/bridge");
    const problem = bridgeSecretProblem();
    if (problem) console.error(JSON.stringify({ level: "error", msg: `the live website can't reach this backend: ${problem}` }));
  }
  // hourly: close long-unpaid orders, drop old visit counts, rate-limit windows and sessions
  const { startHousekeeping } = await import("./server/housekeeping");
  startHousekeeping();
}
