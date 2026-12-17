# Pouchwale Mini — shop, admin panel and API

Order custom-printed pouches online, dispatched in 9 working days. One Next.js app holds three things:

- **The shop** (`/`, `/order`, `/account`): 3D pouch designer, instant server price, checkout, call-back form.
- **The admin panel** (`/admin`): orders, customers, call-backs, analytics, every text on the site, the logo,
  products, sizes and prices, admins and roles, API keys, audit log, Excel downloads.
- **A versioned API** (`/api/v1/...`): read-only data for other apps and pages, described in `/api/v1/openapi.json`.

Stack: Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL (Drizzle ORM) ·
Three.js / React Three Fiber · Framer Motion · GSAP · ExcelJS. Design: PouchWale design system.

## Run it on your computer

Needs Node.js 22 or newer.

```powershell
npm install
copy .env.example .env.local      # then check DATABASE_URL
npm run db:dev                    # a local PostgreSQL on port 54329, data kept in .pgdata (leave it running)
npm run dev                       # http://localhost:3000
```

The database tables are created automatically when the app starts (migrations in `/drizzle`).
Then open **`/admin`**: the first time, it asks you to create the first admin (a superadmin). That page closes for good
once the first admin exists; everyone else is added from **Admins & roles**.

```powershell
npm run build                     # production build
npm start                         # serve the build
npm run db:generate               # after changing src/server/db/schema.ts: writes a new migration
npm run db:studio                 # browse the database
```

## Settings (environment variables)

| Name | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. Required in production (the app refuses to start without it). |
| `DB_POOL_MAX` | Optional, database connections per instance (default 10). |

Never commit real values; `.env.local` is ignored by git.

## Admin panel

| Screen | Permission | What you can do |
|---|---|---|
| Dashboard | `dashboard.view` | Sales, orders, visitors, conversion, funnel, best sellers, pincodes, call-back topics, devices (7/30/90/365 days) |
| Orders | `orders.view` / `orders.update` | Search and filter, open an order, change status, courier and AWB, add history notes, internal notes |
| Customers | `customers.view` / `customers.update` | Everyone who ordered or asked for a call-back (matched by mobile), totals, their orders and requests |
| Call-backs | `leads.view` / `leads.update` | Requests from the contact form; mark contacted or closed |
| Excel | `export.download` | The Excel button on Orders, Customers and Call-backs downloads exactly what the filters show |
| Website content | `content.edit` (+ `media.manage` to upload) | Every text on the site, FAQ, steps, policies, banner, menu labels and the logo |
| Products & prices | `catalog.edit` | Names, sizes (mm), company details, tolerance, dispatch days, the 36-price list, GST and shipping |
| Admins & roles | `users.manage` | Add admins (one-time password), roles with a permission checklist, disable, reset passwords |
| API keys | `apikeys.manage` | Create read-only keys with chosen scopes, revoke them |
| Audit log | `audit.view` | Every admin change, with the value before and after |

Permissions are declared once in `src/server/permissions.ts`; who gets them is decided in the admin panel.
Saved text, prices and logo show on the live site at once (cached pages are refreshed on save).

## API v1

| Endpoint | Access |
|---|---|
| `GET /api/v1/health` | public |
| `GET /api/v1/catalog`, `GET /api/v1/content?section=…` | public |
| `GET /api/v1/orders`, `/orders/{code}` | key scope `orders:read` |
| `GET /api/v1/customers`, `/customers/{id}` | key scope `customers:read` |
| `GET /api/v1/leads` | key scope `leads:read` |
| `GET /api/v1/analytics/summary?days=30` | key scope `analytics:read` |
| `GET /api/v1/media/{id}` | public (uploaded images) |
| `POST /api/v1/events` | the shop's own anonymous visit counter |

Send keys as `Authorization: Bearer pwk_…`. Lists take `limit` (max 100), `offset`, `q`, `status`, `from`, `to`
(YYYY-MM-DD, India time). Errors always look like `{ "error": { "code", "message" } }`. Internal notes are never returned.
Breaking changes will go to `/api/v2`; v1 keeps working.

## Where things live

- `src/server/db/schema.ts` — tables; `drizzle/` — migrations; `src/instrumentation.ts` — runs migrations on start
- `src/server/` — auth, permissions, queries, analytics, Excel export, rate limits, audit
- `src/content/registry.ts` — every editable text with today's wording as default (add a field here to make more text editable)
- `src/server/site.ts` — cached catalog, prices and content; `src/lib/pricing.ts` — server-side pricing
- `src/app/(site)/` — the shop; `src/app/admin/` — the admin panel; `src/app/api/v1/` — the API

## Still placeholders

- **Prices** are sample figures until the real list is entered in Products & prices.
- **Payments and OTP** are a staging demo: no money is taken, the OTP accepts any 6 digits. Razorpay comes later.
- **Customer account page** still lists orders from the browser's own storage (real orders are in the admin panel),
  because the demo OTP can't prove who owns a mobile number.
- **Working days**: Monday to Saturday until a holiday list is added.
