# Pouchwale Mini — backend, admin panel and API

The shop (the three slides, its text, look and behaviour) is the frontend and is **not changed** by the backend.
The backend sits behind it: the shop's own server functions (`src/app/actions.ts`, `src/app/lead-actions.ts`,
`src/lib/pricing.ts`) keep their names, inputs and replies, and now save to PostgreSQL. Everything else is new:
`/admin`, `/api/v1`, `src/server/`, `src/proxy.ts` and `drizzle/`.

The shop's root layout and home page live in `src/app/(site)/` (moved unchanged), so the admin panel can have its own
root layout without the shop's header, cart and 3D pouch.

## What the shop now saves

| Shop action | Saved as | Seen in the admin |
|---|---|---|
| Free sample kit form | Enquiry `PWM-KIT-…` with name, mobile (OTP-checked flag), email, address, pincode, what they will pack | Sample kits |
| Checkout | Order `PWM-…`, re-priced on the server, with address, city, pincode, GST number and the four ticked boxes | Orders |
| Both | Customer, matched by mobile number | Customers |
| Prices in the designer and cart | Read from the price list | Prices |
| Visits and funnel | Anonymous counts: visit, design changed, cart priced, order, kit request | Dashboard |

Visits are counted on our own server (`src/proxy.ts`) with a random first-party visitor id cookie (`pwm_vid`):
never a name, number or IP, and no third parties.

## Run it on your computer

Needs Node.js 22 or newer.

```powershell
npm install
copy .env.example .env.local      # then check DATABASE_URL
npm run db:dev                    # a local PostgreSQL on port 54329, data kept in .pgdata (leave it running)
npm run dev                       # http://localhost:3000
```

Tables are created automatically when the app starts (migrations in `/drizzle`). Then open **`/admin`**: the first time,
it asks you to create the first admin (a superadmin). That page closes for good once the first admin exists.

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
| Dashboard | `dashboard.view` | Sales, orders, visitors, conversion, funnel, best sellers, pincodes, enquiry types, devices (7/30/90/365 days) |
| Orders | `orders.view` / `orders.update` | Search and filter, open an order, change status, courier and AWB, history notes, internal notes |
| Customers | `customers.view` / `customers.update` | Everyone who ordered or asked for a sample kit (matched by mobile), totals, their orders and requests |
| Sample kits | `leads.view` / `leads.update` | Kit requests with the posting address; mark contacted or closed |
| Excel | `export.download` | The Excel button on Orders, Customers and Sample kits downloads exactly what the filters show |
| Prices | `catalog.edit` | The 36-price list, GST and shipping. Quotes, carts and orders use it at once |
| Admins & roles | `users.manage` | Add admins (one-time password), roles with a permission checklist, disable, reset passwords |
| API keys | `apikeys.manage` | Create read-only keys with chosen scopes, revoke them |
| Audit log | `audit.view` | Every admin change, with the value before and after |

Pouch types, finishes, sizes, quantities, company details and all wording come from the shop's own
`src/lib/catalog.ts` and components, so they are changed in the frontend, not in the admin panel.

## API v1

| Endpoint | Access |
|---|---|
| `GET /api/v1/health` | public |
| `GET /api/v1/catalog` | public: products, finishes, sizes, quantities, company, rules, prices |
| `GET /api/v1/orders`, `/orders/{code}` | key scope `orders:read` |
| `GET /api/v1/customers`, `/customers/{id}` | key scope `customers:read` |
| `GET /api/v1/leads` | key scope `leads:read` |
| `GET /api/v1/analytics/summary?days=30` | key scope `analytics:read` |
| `GET /api/v1/openapi.json` | public description of the API |

Send keys as `Authorization: Bearer pwk_…`. Lists take `limit` (max 100), `offset`, `q`, `status`, `from`, `to`
(YYYY-MM-DD, India time). Errors always look like `{ "error": { "code", "message" } }`. Internal notes are never returned.
Breaking changes will go to `/api/v2`; v1 keeps working.

## Still placeholders

- **Prices** are the sample figures until the real list is saved once in Admin → Prices.
- **Payments and OTP** are a staging demo: no money is taken, the OTP accepts any 6 digits. Razorpay comes later.
