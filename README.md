# Pouchwale Mini

An online shop for custom-printed stand-up pouches. Customers design a pouch on a live 3D model, choose finish,
size, quantity and variants, see the price, place an order and send their front and back artwork. The team runs
everything from an admin panel: orders, customers, enquiries, prices, website wording, payments, OTP and users.

**Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL with Drizzle ORM ·
Three.js / React Three Fiber (3D pouch) · GSAP and Framer Motion (motion) · Razorpay (payments) · exceljs (exports).

More detail on the backend, admin panel, bridge, security and API: **[BACKEND.md](BACKEND.md)**.

---

## Quick start (on your computer)

Needs **Node.js 22 or newer**.

```powershell
npm install
copy .env.example .env.local      # then fill in the values (see "Settings" below)
npm run db:dev                    # a local PostgreSQL on port 54329, data kept in .pgdata (leave it running)
npm run dev                       # http://localhost:3000
```

Database tables are created automatically when the app starts (migrations are in `drizzle/`).
Open **`/admin`**. The first time, it asks you to create the first admin (a superadmin); that page closes for good
once an admin exists.

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Production build |
| `npm run start` | Runs the production build |
| `npm run lint` | ESLint |
| `npm run db:generate` | New migration from `src/server/db` schema changes |
| `npm run db:studio` | Drizzle Studio, to browse the database |

---

## How it is hosted (two servers)

| Server | Branch | Role |
|---|---|---|
| **Live website** (`pouchwale-mini.onrender.com`) | `main` | What customers see. Has **no database**; shop actions are passed to v1 over a signed, encrypted bridge. |
| **v1** (`pouchwale-mini-v1.onrender.com`) | `backend-v1` | Database, admin panel and API. Its own shop pages send visitors to the live website. |

Both run from the same code; which role a server plays depends on its settings. After pushing to GitHub, deploy
both services from Render. `/api/v1/health` on each shows which commit it runs.

---

## Settings (environment variables)

Copy `.env.example` to `.env.local` for development. On Render, set them in each service's **Environment** tab.
Never put real values in the code or in this repository.

| Name | Where | What it is |
|---|---|---|
| `DATABASE_URL` | v1 / local | PostgreSQL connection string |
| `SETTINGS_SECRET` | v1 | Encrypts the payment, OTP and WhatsApp keys saved in the admin. 32+ random characters. **Keep it the same forever and keep a safe copy**: if it changes, those keys must be entered again. |
| `LIVE_SITE_URL` | v1 | Address of the live website |
| `LIVE_SOURCE_URL` | live | Address of v1 |
| `BRIDGE_SECRET` | both | Same random value on both servers (base64url, 32+ random bytes); locks everything the two sites send each other. How to make one: BACKEND.md |
| `ADMIN_REQUIRE_2FA` | v1 | `true` makes two-step login (authenticator app) compulsory for every admin, except anyone a superadmin removes it for (Admins & roles). Keep on. |
| `SITE_URL`, `SITE_INDEXABLE` | live | Public address, and `true` to let search engines index the site |
| `ADMIN_URL` | v1 | Address used for links in team emails |
| `ALLOW_DEMO_ORDERS` | v1 | `true` allows test orders without payment. **Remove before going live.** |
| `OTP_DEMO` | v1 | `true` puts only the OTP in demo mode (no SMS, any 6 digits pass); payments stay real. **Remove before going live.** |
| `OTP_NO_SEND_LIMITS` | v1 | `true` lifts the limits on OTPs, sample kits, orders and uploads per mobile and per visitor, for testing. **Remove before going live.** |
| `OTP_MOBILE_*`, `OTP_VISITOR_*`, `OTP_WRONG_*`, `OTP_SENDS_PER_HOUR`, `ORDERS_*`, `LEADS_*`, `*_PER_VISITOR`, `*_PER_MOBILE`, `DB_POOL_MAX`, `ARTWORK_*`, `DEMO_ORDERS_PER_DAY` | optional | Limits (see `.env.example` and BACKEND.md) |

Make a random secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

---

## Folder map

```
src/
  app/(site)/        the shop: home page with the 3D pouch and 5-step designer, account page
  app/admin/         admin panel: orders, customers, enquiries, catalog and prices, website content,
                     visual editor, payments & OTP, users and roles, API keys, audit log, live website
  app/api/v1/        JSON API (orders, customers, leads, catalog, analytics, artwork, payments, bridge, health)
  app/*-actions.ts   server functions the shop calls (quote, order, OTP, artwork, leads, pincode)
  components/        shop UI, 3D pouch, designer steps, motion helpers
  content/           editable website wording (registry of every text the admin can change)
  lib/               catalog, pricing helpers, shared utilities
  server/            backend: database, auth, permissions, payments, OTP, artwork storage, encryption,
                     bridge to the live site, rate limits, exports, audit log
  proxy.ts           request proxy: visit counting, security headers, admin routing
drizzle/             database migrations (SQL)
public/              images, logo, 3D assets
docs/                audits and notes
scripts/dev-db.mjs   local PostgreSQL for development
```

---

## Security, in short

- Admin passwords hashed with scrypt; login rate-limited; optional (now compulsory on v1) two-step login.
- Every admin action is checked against the admin's role permissions; API keys can't get more access than their creator.
- Saved payment, OTP and WhatsApp keys are encrypted (AES-256-GCM) with `SETTINGS_SECRET`.
- Prices are always worked out on the server; Razorpay payments are checked by signature before an order is marked paid.
- The live site has no database and no admin; the bridge to v1 uses encrypted, signed, single-use messages.
- Strict security headers and Content Security Policy; source maps are not published.

Full details in BACKEND.md → "Security and encryption".

---

## Before going live

1. Remove `ALLOW_DEMO_ORDERS`, `OTP_DEMO` and `OTP_NO_SEND_LIMITS` on v1, and switch payments and OTP back on in **Admin → Payments & OTP**.
2. Move the database to a paid plan (the free one expires).
3. Keep `ADMIN_REQUIRE_2FA=true`.
4. Add the site to Google Search Console and submit `/sitemap.xml`.
5. Replace any remaining sample prices, dimensions and placeholder photos.
