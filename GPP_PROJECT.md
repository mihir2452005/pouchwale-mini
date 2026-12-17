# GPP project decisions — Pouchwale Mini

Recorded 17 Dec 2026 (branch `backend-v1`).

| Block | Decision | Notes |
|---|---|---|
| 1. Frontend (PouchWale design) | Yes | Shop already in the design system; admin panel built with the same tokens and classes |
| 2. Scalable backend | Yes | Next.js 16 server (route handlers + Server Actions), PostgreSQL via Drizzle, migrations on start, hosted on Render |
| 3. GPP User Master | No | Admins log in with email + password stored here. Customers keep the demo OTP for now |
| 4. Task score | No (skipped) | The app has no assigned tasks |
| 5. Superadmin & permissions | Yes | Permission catalog in code, roles and admins edited in /admin; first superadmin from the one-time /admin/setup page |

## Other decisions

- Database: PostgreSQL. Local development uses an embedded PostgreSQL (`npm run db:dev`); Render PostgreSQL in production.
- Images and logo are stored in PostgreSQL (`media` table), served from `/api/v1/media/{id}`.
- Customer data lives only in the admin panel; admins download Excel files from there. No live Excel Online sync.
- Analytics: first-party and anonymous (per-tab visitor id, no cookies, no third parties), shown on the admin dashboard.
- API: versioned under `/api/v1`, read-only, API keys with scopes for other apps.
- Payments: Razorpay later. Customer login: demo OTP for now.
- Deploy: Render free tier first (web service + free PostgreSQL, which Render deletes after 30 days unless upgraded).
  Confirm plan and cost with the owner before creating anything.
