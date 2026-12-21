# Production readiness audit — 21 Dec 2026

Scope: the whole repo on `v1-sync` (backend, bridge between the live site and v1, payments, OTP, artwork, admin, checkout and designer).
Goal: is it safe and able to serve ~10,000 people at the same time?

**Short answer:** the code is careful in the places that matter most for money (server-side pricing, Razorpay signature checks, one-time "mark paid"), but it is **not ready for 10,000 concurrent visitors as deployed**. The blockers are infrastructure and a few specific bugs below, not a rewrite.

Checked: `npx tsc --noEmit` passes. `npm audit --omit=dev`: 8 issues (2 high), all inside `exceljs`.
Not done: no load test was run, and 3D/browser performance was not measured.

---

## Critical: fix before a big launch

### 1. The setup can't carry 10,000 concurrent users
- Every order, OTP, payment, login, tracking and artwork call on the live site is forwarded to **one v1 server** (`src/server/v1-client.ts`). If v1 is asleep, slow or down, every one of those actions fails for everyone.
- Code comments say both sites and the database are on **Render's free plans**. Free web services sleep and have very little CPU and memory. The free database is 1 GB.
- Customer artwork is stored **inside Postgres** as `bytea` (`src/server/artwork.ts:32`, ceiling 950 MB). A few hundred print files fill the database. After that, artwork uploads and eventually orders stop.
- There's no CDN. Images on the live site are piped through to v1 on every first view (`src/app/api/v1/media/[id]/route.ts:14`).

**Fix:** move to paid plans with at least 2 instances of each site and a paid Postgres with backups. Move artwork to object storage (S3 or Cloudflare R2) using signed uploads. Put a CDN in front. Then load-test (for example with k6) at the target traffic.

### 2. A config mistake makes orders vanish without any error — FIXED
In `src/server/bridge.ts:39`, `bridged()` needs both `LIVE_SOURCE_URL` and `LIVE_REFRESH_SECRET`. If the secret is missing or misspelled on the live site, the server still starts (`src/instrumentation.ts:10` only checks the URL). Then:
- `placeOrder` returns a **fake** `PWM-xxxxxx` "success" and saves nothing (`src/app/actions.ts:72-77`).
- `submitLead` does the same with sample-kit requests (`src/app/lead-actions.ts:70`).
- OTP runs in demo mode.

The customer thinks they ordered, and you never hear about it.

**Fix:** in production, refuse to start when `LIVE_SOURCE_URL` is set without a secret of at least 32 characters. Also make the "no database" branches return an error instead of a fake success.

### 3. Every per-IP rate limit can be bypassed (SMS-bill and spam risk) — FIXED (verify on Render, see below)
The client IP is taken from the **first** `X-Forwarded-For` value (`src/server/auth.ts:24`, `src/server/v1-client.ts:26`). The visitor controls that value, and the proxy adds the real IP at the end. An attacker can send a new fake IP with every request. That defeats:
- OTP limits (8 per IP). Cycling through mobile numbers then means unlimited SMS sends on your miniOrange bill. This is a common SMS-pumping fraud.
- Order, sample-kit and tracking limits, and the per-IP admin login limit.

**Fix:** use the IP your host's proxy adds (the rightmost entry, or the host's trusted client-IP header). Add a global cap on OTP sends per hour, and a captcha or Turnstile check before sending an OTP.

### 4. Demo mode accepts unverified orders in production
While OTP or payments are switched off in the admin, any 6 digits pass the OTP check. Orders are then saved as real `demo_unpaid` orders, and the team gets an email for each (`src/server/otp.ts:42-46`, `src/app/actions.ts:82-88`). Together with #3, a bot can fill the order list.

**Fix:** treat "OTP and payments switched on" as a launch requirement. Better still, refuse demo orders when `NODE_ENV=production`.

---

## High

### 5. The designer can crash the whole page — FIXED
`src/components/configurator/Configurator.tsx:57-63` calls `getQuote` with no `try/catch`. One rejected call throws into the page's error boundary, and the shop shows the error page. Rejections are normal in production:
- the network drops on a phone;
- an old tab calls Server Actions that no longer exist after a redeploy;
- an admin removes a quantity (`qtyGone`).

Answers can also arrive out of order, so a stale price can overwrite the current one. `CartDrawer.tsx:46-56` already handles both cases correctly; copy that pattern (a `stale` flag plus `catch`).

### 6. Price and content caches don't sync across instances
`getPricing` and `getContent` (`src/server/site.ts:103`, `:136`) use `"use cache"`, which is kept in each server's memory. `updateTag` and `revalidateTag` clear it only on the instance that handled the admin's click. The other instances keep **old prices and wording for up to an hour or more**. The live site's `/api/v1/live-refresh` also reaches only one instance.

This becomes a real pricing bug as soon as you run more than one instance, which #1 requires.

**Fix:** add a shared cache handler (Redis), or use short cache lifetimes and accept the delay.

### 7. Admins with "users.manage" can make themselves superadmins
Someone with `users.manage` who is not a superadmin can create a role with every permission and assign it to themselves (`src/app/admin/actions.ts:557`, `:526`). They can also disable a superadmin, as long as another one remains (`:532`).

**Fix:** only allow granting permissions you already hold, only let superadmins change roles, and block changes to superadmin accounts by non-superadmins.

---

## Medium

8. **Analytics writes on every request, missing an index:** `recordEvent(..., once)` (`src/server/store.ts:116-119`) looks up `visitor_id` with no index (`schema.ts:277` indexes only type and date). Each price check scans every event of that type from the last 30 minutes. Page views insert a row each, and the database pool is 10 connections (`db/index.ts:24`).
   - Add an index on `(visitor_id, type, created_at)`.
   - Raise `DB_POOL_MAX` along with the plan.
   - Add a retention job for `events` and `rate_limits`, which grow forever.
9. **Integration settings are read on every action:** `readStored()` (`src/server/integrations.ts:43`) queries and decrypts the settings on every OTP, order and payment call, two or three times per checkout. Cache them for about 30 seconds.
10. **The migration lock uses pooled connections:** `pg_advisory_lock` and `pg_advisory_unlock` (`src/server/db/migrate.ts:14,24`) can run on different connections. The unlock then silently fails, and the lock is held until that idle connection closes. Other instances wait at startup. Use one `pool.connect()` client for lock, migrate and unlock.
11. **Abandoned "pending" orders pile up:** every Pay retry after a cart or address change creates a new pending order, and none ever expire. Auto-cancel pending orders older than 24 hours.
12. **Shipping is charged once per cart line:** `quoteCart` and `createOrder` add `shippingPaise` for every line (`src/app/actions.ts:35`, `src/lib/pricing.ts:35`). Ticking three quantities charges shipping three times. Confirm that's intended.

## Low
13. `artworkName` is always saved as null. `ConfigSchema` strips it (`src/lib/pricing.ts:13`), so `src/server/store.ts:49` never sees it.
14. `npm audit` reports 2 high and 6 moderate issues, all via `exceljs` → `unzipper`/`uuid`. The app only writes Excel files, so real exposure is low. Watch for an `exceljs` update.
15. Customer login cookies are stateless and last 30 days, so there's no way to sign a customer out remotely.
16. `lookupPincode` has no rate limit, and its memory cache is per instance. India Post's free API may throttle you at high traffic.
17. The cart lives in `localStorage` with no sync between tabs. `setItem` can throw in private mode or when storage is full, which breaks Add to cart.

## Already done well
- Prices are always recomputed on the server.
- Razorpay is checked against the stored order id, the webhook signature is checked on the raw body, and "mark paid" runs only once.
- Passwords use scrypt. Sessions and API keys are stored hashed, and secret comparisons are constant-time.
- Tokens are sealed with AES-GCM and their purpose is bound in.
- Uploaded SVGs are served sandboxed.
- Security headers are set, SQL is parameterized, and every input goes through zod.
- Every admin action checks permissions on the server.

## Suggested order
1. Fixes #2, #3 and #5. These are small code changes.
2. #7 and #10.
3. Infrastructure (#1) and the multi-instance cache (#6), then a load test.
4. The rest.

---

## Status: 21 Dec 2026

| # | Issue | Status |
|---|---|---|
| 1 | Capacity (free plans, one v1, artwork in Postgres, no CDN) | **Open: hosting decisions.** Paid plans, object storage for artwork, a CDN |
| 2 | Fake orders on a misconfigured live site | Fixed |
| 3 | Spoofable client IP | Fixed (Cloudflare client-IP headers, hourly OTP cap) |
| 4 | Demo orders in production | Fixed (refused on the internet unless `ALLOW_DEMO_ORDERS=true`) |
| 5 | Designer crash on a failed price | Fixed |
| 6 | Caches not shared across instances | **Open: only matters with 2+ instances.** Needs a shared cache (Redis) when scaling out |
| 7 | `users.manage` could escalate | Fixed (only superadmins edit roles) |
| 8 | Analytics index and retention | Fixed (index `events_visitor_type_created_idx`, hourly clean-up of events > 400 days, rate limits, expired sessions) |
| 9 | Settings read on every action | Fixed (30-second cache, cleared on save) |
| 10 | Migration lock on pooled connections | Fixed (one connection for lock, migrations, unlock) |
| 11 | Unpaid orders pile up | Fixed (closed after 48 h; a late payment reopens them) |
| 12 | Shipping charged per cart line | **Open: business decision** |
| 13 | `artworkName` dropped | Not a bug: the designer has no artwork step, so it is never set |
| 14 | `exceljs` advisories | Open: 4.4.0 is the latest version; only used to write Excel in the admin |
| 15 | Customer login can't be revoked | Open (low) |
| 16 | Pincode lookup unlimited | Fixed (300 per 10 minutes per visitor address; mobile networks share addresses) |
| 17 | Cart storage errors and tabs out of sync | Fixed |
| — | Admin 2FA, v1 shop closed, stricter CSP | Added (see BACKEND.md for `ADMIN_REQUIRE_2FA`, `V1_PUBLIC_SHOP`) |
