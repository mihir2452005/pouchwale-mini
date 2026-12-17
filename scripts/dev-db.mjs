// Local PostgreSQL 17 for development, with no install and no admin rights: `npm run db:dev`.
// Data lives in ./.pgdata (git-ignored). Leave it running in its own terminal while you use `npm run dev`.
// Connection: postgres://postgres:postgres@localhost:54329/pouchwale
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";

const dataDir = new URL("../.pgdata", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port: 54329, persistent: true,
  // UTF-8 so ₹ and Gujarati text store correctly (Windows would otherwise pick its own code page)
  initdbFlags: ["--encoding=UTF8", "--locale=C"] });

if (!existsSync(`${dataDir}/PG_VERSION`)) await pg.initialise();
await pg.start();
try { await pg.createDatabase("pouchwale"); } catch { /* already there */ }
console.log("Dev database ready: postgres://postgres:postgres@localhost:54329/pouchwale  (Ctrl+C to stop)");

const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
