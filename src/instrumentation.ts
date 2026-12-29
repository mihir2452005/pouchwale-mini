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
      // without BRIDGE_SECRET the published words and prices and the shop actions (OTP, orders, payments, sample kits)
      // can't reach this site: refuse to start, so the version already running stays up
      const { bridgeSecretProblem } = await import("./server/bridge");
      const problem = bridgeSecretProblem();
      const bridgeOff = `bridge to v1 is off: ${problem}. Set the same BRIDGE_SECRET as on v1, then restart.`;
      if (problem && process.env.NODE_ENV === "production") throw new Error(bridgeOff);
      if (problem) console.error(JSON.stringify({ level: "error", msg: bridgeOff }));
      console.log(JSON.stringify({ level: "info", msg: "live site mode: content from the replica", source: process.env.LIVE_SOURCE_URL }));
      // in the background: the server starts answering at once
      if (!problem) void import("./server/live").then(m => m.keepUpWithReplica());
      if (!problem) void import("./server/visits").then(m => m.sendVisitsOnExit());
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
  // hourly: drop old visit counts, rate-limit windows and sessions
  const { startHousekeeping } = await import("./server/housekeeping");
  startHousekeeping();
  // every 5 minutes: orders whose time has come move to the next step by themselves, missed payments are looked up, unpaid
  // orders closed after 48 hours, and emails that failed sent again
  const { startPipeline } = await import("./server/pipeline");
  startPipeline();
  // every 5 minutes: does Razorpay answer and accept our keys? The team is emailed when it stops, and when it is back
  const { startRazorpayCheck } = await import("./server/payment-alerts");
  startRazorpayCheck();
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
  for (const [name, on] of [["ALLOW_DEMO_LOGIN", process.env.ALLOW_DEMO_LOGIN === "1"], ["ALLOW_DEMO_ORDERS", process.env.ALLOW_DEMO_ORDERS === "true"]] as const) {
    if (on) console.error(JSON.stringify({ level: "error", msg: `${name} is on: while SMS OTP is off, anyone can use any mobile number. Remove it before real customers come.` }));
  }
  const secrets = ["BRIDGE_SECRET", "SETTINGS_SECRET", "ADMIN_SETUP_TOKEN", "ADMIN_RECOVERY_TOKEN"]
    .map(n => [n, process.env[n]?.trim()] as const).filter((x): x is readonly [string, string] => Boolean(x[1]));
  for (let i = 0; i < secrets.length; i++) for (let j = i + 1; j < secrets.length; j++) {
    if (secrets[i][1] === secrets[j][1]) console.error(JSON.stringify({ level: "error", msg: `${secrets[i][0]} and ${secrets[j][0]} are the same value: give each its own random secret` }));
  }
}
