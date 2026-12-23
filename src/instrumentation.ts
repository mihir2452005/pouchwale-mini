/**
 * Runs once when the server starts. Brings the database up to date before any request is served.
 * Skipped while building (no database needed for `next build`) and in the edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.NODE_ENV === "production") checkLinkSettings();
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

/**
 * The two sites talk over the internet with shared secrets: refuse plain http between them (secrets and published
 * prices would travel readable), and warn when one secret is reused for another job (a leak of one would expose both).
 */
function checkLinkSettings() {
  for (const name of ["LIVE_SOURCE_URL", "LIVE_SITE_URL"] as const) {
    const v = process.env[name]?.trim();
    if (v && !/^https:\/\//i.test(v) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(v)) {
      throw new Error(`${name} must start with https:// (it carries shared secrets). Fix it in the hosting settings, then restart.`);
    }
  }
  const secrets = ["BRIDGE_SECRET", "LIVE_REFRESH_SECRET", "SETTINGS_SECRET", "ADMIN_SETUP_TOKEN", "ADMIN_RECOVERY_TOKEN"]
    .map(n => [n, process.env[n]?.trim()] as const).filter((x): x is readonly [string, string] => Boolean(x[1]));
  for (let i = 0; i < secrets.length; i++) for (let j = i + 1; j < secrets.length; j++) {
    if (secrets[i][1] === secrets[j][1]) console.error(JSON.stringify({ level: "error", msg: `${secrets[i][0]} and ${secrets[j][0]} are the same value: give each its own random secret` }));
  }
}
