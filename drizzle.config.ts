import { defineConfig } from "drizzle-kit";

// `npm run db:generate` turns changes in src/server/db/schema.ts into a new SQL migration in /drizzle.
// Migrations run automatically when the server starts (src/instrumentation.ts).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/pouchwale" },
});
