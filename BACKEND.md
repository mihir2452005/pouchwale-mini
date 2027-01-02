# Pouchwale Mini — backend, admin panel and API

The shop (the three slides, their look and behaviour) is the frontend. The backend sits behind it, and its
**words and logo are editable from Admin → Website content** (see below); until something is edited the shop looks
exactly as the frontend wrote it. the shop's own server functions (`src/app/actions.ts`, `src/app/lead-actions.ts`,
`src/lib/pricing.ts`) keep their names, inputs and replies, and now save to PostgreSQL. Everything else is new:
`/admin`, `/api/v1`, `src/server/`, `src/proxy.ts` and `drizzle/`.

The shop's root layout and home page live in `src/app/(site)/` (moved unchanged), so the admin panel can have its own
root layout without the shop's header, cart and 3D pouch.

## What the shop now saves

| Shop action | Saved as | Seen in the admin |
|---|---|---|
| Free sample kit form | Enquiry `DG-KIT-0001`, `DG-KIT-0002`, … with name, mobile (OTP-checked flag), email, address, pincode, what they will pack | Sample kits |
| Checkout | Order `ORD-0001`, `ORD-0002`, … (one continuous series), re-priced on the server, with address, city, pincode, GST number and the four ticked boxes | Orders |
| Both | Customer, matched by mobile number | Customers |
| Prices in the designer and cart | Read from the price list | Prices |
| Visits and funnel | Anonymous counts: visit, design changed, cart priced, order, kit request | Dashboard |

Visits are counted on our own server (`src/server/visits.ts`; the live website sends them to v1 over the bridge) with a random first-party visitor id cookie (`pwm_vid`):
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

## Automatic checks (GitHub)

`.github/workflows/checks.yml` runs on every push, in two parts at the same time:

- **Code and rules**: lint, types, and `tests/rules.test.ts` (GST numbers, invoice tax, working days, file types, sealed tokens, order of the migrations).
- **Build, order and artwork**: the production build, then `tests/site.test.ts`. It starts a new empty database, v1 and the public shop, places an
  order, sends an artwork file through the shop into the database, downloads it as an admin and compares every byte.

The checks use made-up keys and a database that is thrown away: no secrets belong in GitHub. A failed check stops a deploy only when both
Render services are set to it: **Settings → Build & Deploy → Auto-Deploy → After CI Checks Pass**.

```powershell
npm run lint; npm run typecheck; npm run test:rules
npm run build; npm run test:site  # the site test uses the last build
```

## Settings (environment variables)

| Name | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. Required in production (the app refuses to start without it). |
| `DB_POOL_MAX` | Optional, database connections per instance (default 10). |
| `ARTWORK_DB_LIMIT_MB` | v1 only. Artwork is kept in the database; new files are refused once the whole database reaches this many MB (default 950, for Render's free 1 GB). After moving to a bigger database, set it to about 85% of its disk (15 GB = `13000`), or uploads still stop at 950 MB. The team is emailed at 80% of it. |
| `OTP_SENDS_PER_HOUR` | Optional, the most OTP text messages the whole shop sends in an hour (default 120). |
| `OTP_MOBILE_MAX`, `OTP_MOBILE_MINUTES` | Optional, OTP texts to one mobile number: 5 in 10 minutes. |
| `OTP_MOBILE_LONG_MAX`, `OTP_MOBILE_LONG_HOURS` | Optional, and at most 8 in 3 hours. The hours (at most 24) are also the longest wait a customer can be shown. |
| `OTP_VISITOR_MAX`, `OTP_VISITOR_MINUTES`, `OTP_VISITOR_HOURLY_MAX` | Optional, OTP texts from one internet connection: 8 in 10 minutes and 15 an hour. |
| `OTP_WRONG_MAX`, `OTP_WRONG_HOURS` | Optional, wrong codes typed for one number: 10 in 3 hours (at most 50). |
| `ORDERS_PER_VISITOR`, `ORDERS_VISITOR_MINUTES` | Optional, orders started from one connection: 10 in 10 minutes. |
| `LEADS_PER_VISITOR`, `LEADS_VISITOR_MINUTES` | Optional, sample kit requests from one connection: 5 in 10 minutes. |
| `LEADS_PER_MOBILE`, `LEADS_MOBILE_HOURS`, `LEADS_PER_DAY` | Optional, and 2 per number in 24 hours, 100 of each kind a day for the whole shop. |
| `PAY_PER_VISITOR`, `LOGIN_PER_VISITOR`, `SAVED_DETAILS_PER_VISITOR`, `TRACK_PER_VISITOR` | Optional, from one connection in 10 minutes: 20 kit or extra payments (and 20 payment checks), 20 sign-ins, 30 saved-details lookups, 60 order lookups. |
| `ARTWORK_PER_VISITOR`, `ADDRESS_PER_MOBILE` | Optional, in an hour: 30 artwork uploads started from one connection, 10 address changes by one number. |
| `DEMO_ORDERS_PER_VISITOR`, `DEMO_ORDERS_PER_MOBILE`, `DEMO_ORDERS_PER_DAY` | Optional, orders without a real OTP check: 3 per connection an hour, 2 per number a day (both 20 while `OTP_DEMO` is on), 30 a day for the whole shop. |

All of these are set on v1 and read in `src/server/limits.ts`. A value that is not a whole number in range is ignored, with a warning in the logs. The wording is in **Website content → Error messages**.

| Name | What it is |
|---|---|
| `ADMIN_REQUIRE_2FA` | `true` = every admin must switch on two-step login (Your account) before using the rest of the admin panel. Turn it on once each admin has set it up. |
| `ADMIN_NEW_DEVICE_CODE` | Optional. `false` stops the emailed code for a new browser. Only for when the shop's email is broken and an admin is stuck; remove it again afterwards. |
| `PAGES_PER_VISITOR`, `BUSY_AFTER_MS` | Optional, flood protection, set on each site: 300 pages and data calls a minute per connection; 150 = how many milliseconds behind the server may be before it lets fewer new visits in. |
| `V1_PUBLIC_SHOP` | v1 only. By default, when `LIVE_SITE_URL` is set, visitors to v1's shop pages are sent to the live website and v1's shop actions refuse them; signed-in admins still see v1's shop. `true` keeps v1's shop open to everyone. |

Never commit real values; `.env.local` is ignored by git.

## Admin panel

| Screen | Permission | What you can do |
|---|---|---|
| Dashboard | `dashboard.view` | Sales, orders, visitors, conversion, funnel, best sellers, pincodes, enquiry types, devices (7/30/90/365 days) |
| Orders | `orders.view` / `orders.update` | Search and filter, open an order, change status, courier and AWB, history notes, internal notes |
| Customers | `customers.view` / `customers.update` | Everyone who ordered or asked for a sample kit (matched by mobile), totals, their orders and requests, every sign-in to Your orders and every OTP (time, use, device, IP; never the code; kept 400 days) |
| Customer logs | `customers.view` (order entries and chat also need `orders.view`) | Who did what: boxes with the number of customers (ordered, payment failed, artwork, chat, sample kit, OTP not finished), one line per customer, and inside a customer everything they did day by day with every message sent to them: OTPs, sign-ins, steps on the site, orders, payments, artwork, addresses, chat, sample kits, emails and WhatsApp. Read from where each is already kept (`src/server/customer-logs.ts`), nothing is saved twice |
| Where customers stop | `dashboard.view` (the people also need `customers.view`) | The shop as a map: each slide, designer screen and checkout step with the people who saw it, their time and who went on; open a box for the buttons pressed and whom to call. A button is counted by its `data-press` name, listed in `src/lib/slide-map.ts`. Single presses are kept 90 days. v1 has to know a new name before the live shop sends it, so put v1 live first |
| Sample kits | `leads.view` / `leads.update` | Kit requests with the posting address; mark contacted or closed |
| Excel | `export.download` | The Excel button on Orders, Customers, Customer logs, Payments and Sample kits downloads exactly what the filters show |
| Website content | `content.edit`, `media.manage` | Every word on the shop, the logo, product names, company details and the three policies (see below) |
| Prices & sizes | `catalog.edit` | The quantities on offer (1–6 pack sizes, each with its own column of prices), the ± pieces allowance, the dispatch time in working days, the price list, GST, shipping and the pouch sizes (height × width × gusset in mm). Saved as a draft; the designer, 3D pouch, hero seal, order tracking, quotes, carts and orders use it once published. Each order line keeps the size it was ordered with; cart lines for a quantity no longer offered are taken out |
| Admins & roles | `users.manage` | Add admins (one-time password), roles with a permission checklist, disable, reset passwords |
| API keys | `apikeys.manage` | Create read-only keys with chosen scopes, revoke them |
| Audit log | `audit.view` | Every admin change, with the value before and after |

### Website content

- Sections: browser title, logo & company details, menu, slide 1 (intro and guarantee seal), slide 2 (sample kit),
  slide 3 (designer), designer buttons & labels (price box, steps, 3D viewer, artwork, review table), forms & mobile OTP,
  pouch/finish/size names, cart, checkout, order tracking, policies, error messages (also the server's: checkout, sample kit,
  OTP), the words on the sample 3D pouch, and the page-not-found and error pages. Screen-reader labels are fields too.
  Server code sends visitors only these messages (`src/server/messages.ts`); any other error becomes a general one.
- `src/content/registry.ts` holds every field and its default, which is the frontend's own wording. The database
  (`content_sections`) stores what an admin published (`data`) and what is saved but not published (`draft`).
- Text can use `{days}`, `{tolerance}`, `{quantities}`, `{minQty}`, `{maxQty}` (from Prices & sizes), `{company}`, `{address}`, `{email}`, `{phone}`; some fields
  have their own values, named in their help text (`{count}`, `{mobile}`, `{n}`, `{date}`, …). Policies also take
  blank lines for paragraphs, `- ` for bullets and `[words](link)`.
- Uploaded logos are stored in the database (`media`) and served from `/api/v1/media/{id}`.

### Staging: save, preview, publish

- **Save draft** keeps a change as a draft. Visitors keep seeing the published version.
- **Preview on the shop** (`/admin/preview`) opens the real shop with every draft — text, logo and prices — for that
  browser only, with a "Preview — not live yet" bar to publish or leave. It uses Next.js Draft Mode: only a signed-in
  admin with `content.edit` or `catalog.edit` can turn it on, and logging out turns it off. Preview visits are not counted.
- **Publish** (per section, or **Publish all** on Website content; **Publish** on Prices) makes the draft live at once.
  **Discard changes** throws the draft away. **Original wording** puts the built-in wording into the draft.
- The price draft is the `pricing_draft` setting (prices, GST, shipping, quantities, allowance, dispatch days and pouch sizes together). Every publish and discard is in the audit log.
- Still set in code (`src/lib/catalog.ts`): which pouches, finishes and sizes exist (their names, dimensions and prices are edited),
  the working-days rule (Mon–Sat), and the layout and colours. A new frontend component's text needs a field in the registry to become editable.

## Your orders (customer login)

The person button in the shop's header opens `/account`.

- Customers sign in with their mobile number and an OTP, never a password. The session is a signed, httpOnly cookie that lasts 30 days.
- Sign-in on the internet works only when SMS OTP (2Factor, MSG91, Fast2SMS or miniOrange) is switched on in Admin → Payments & OTP. On a developer's computer the demo OTP works. `ALLOW_DEMO_LOGIN=1` would also allow it, but don't set it on a public site.
- The page shows every order placed with that mobile: tracking, items, sizes, totals, address and extra payments.
- **Change address:** the customer can change the address, pincode and city of an order until it is dispatched (`src/lib/address.ts`). Shipping is
  one price per order, so the amount stays the same. The order's History keeps the old and new address, its "Deliver to" says the customer
  changed it, and whoever gets the "New order" emails is emailed. The customer gets the "Delivery address changed" email, also when
  the team changes the address in Admin (not for a delivered or cancelled order).
- **Asking for more money:** open the order in Admin → Orders → Ask the customer to pay. Enter the extra pieces (the amount is suggested from the order's price with GST) or any amount and reason.
  - The customer sees it at the top of Your orders and pays with Razorpay.
  - Copy message and WhatsApp send them the link.
  - It counts as paid only after our server checks Razorpay's signature, or the webhook confirms it.
  - An unpaid request can be withdrawn.
- Every word on the page is in Website content → Your orders.
- The live website, which has no database, lists only the orders placed from that browser.

### Designers and their chat with the customer

- The artwork manager chooses a designer when sending artwork on (Admin → Artwork), and can choose another later. One designer for the whole order.
  Anyone whose role has `artwork.design` can be chosen. Orders sent on before this existed show **Choose one** until someone does.
- A login with only the Designer role sees **My designs**: just their own orders, on every list, page, download and upload (`src/server/designers.ts`).
- The chat (`src/server/chat.ts`; tables `order_chats`, `order_messages`) is open to the customer once the order's payment is verified (`paid`), never before; demo orders have none.
  They open it with the **ASK pouch** in Your orders (`src/components/account/AskPouch.tsx`), signed in with the mobile of the order, and see first names only.
  Until a designer is chosen the artwork manager answers, and their reading counts as read; after that only the designer's does. The manager can answer in every chat.
- An open chat asks for new messages every 10 seconds. A message unread for 5 minutes is emailed by the 5-minute timer: once, until it is read, or again after a day.
  The customer's email is **Customer emails → Message from the designer**; the designer's goes to the email they log in with.
- Messages can not be deleted or changed, by anyone: database triggers refuse it, and an order with messages can not be deleted. Removing an admin login keeps their messages and name.
- The chat closes when the order is dispatched or cancelled. It takes text only. `CHAT_PER_MOBILE` (default 30) limits a customer's messages in 10 minutes.

## The live website and v1 (the bridge)

The live website (pouchwale-mini) has no database. Everything a visitor does there that needs the backend goes
server-to-server to v1's `POST /api/v1/bridge`: OTP, placing an order, Razorpay confirmation, tracking, Your orders
sign-in and orders, extra payments, artwork upload and the sample kit form. So the switches and keys in
Admin → Payments & OTP on v1 apply to both websites, and every order lands in v1's database.

- Sealed with `BRIDGE_SECRET` (protocol pwm-bridge/2, details in `src/server/bridge.ts`), which must be the same on
  both services and is used for nothing else. It is base64url of at least 32 random bytes; make one with
  `node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"`.
  - The secret never travels. Each message gets its own AES-256-GCM key from HKDF-SHA-512 (secret + a 256-bit random
    nonce); the body (action, arguments, visitor details, customer token) is encrypted and authenticated, and the
    method, path, key id, timestamp and nonce are bound to it.
  - v1 accepts a message only within 60 s of its timestamp and only once (it remembers each nonce for a day).
  - v1's answers are sealed too, with a separate key tied to the same request; the live website rejects anything else.
  - Anything that fails a check gets 404, the same as a path that doesn't exist.
  - To change the secret without downtime: on v1 set the new value as `BRIDGE_SECRET` and the old one as
    `BRIDGE_SECRET_PREVIOUS`; then set the new value on the live website; then remove `BRIDGE_SECRET_PREVIOUS`.
- "Send to live website" is sealed the same way: v1's "reload now" message, and the words, logo and prices the live
  website then asks for (`src/server/live.ts`). `LIVE_REFRESH_SECRET` is no longer used and can be deleted from both services.
  - Changing `BRIDGE_SECRET`: until the live website has the new value too, a publish reaches it within 15 minutes, not at once.
  - First deploy of this version: v1 (`backend-v1`) first, and the live website (`main`) once v1 runs it. The live website
    reads its prices from v1 while it builds, and an older v1 can't answer the sealed question.
- The visitor's IP and browser go along, so v1's rate limits apply per visitor.
- The customer-login cookie on the live website holds a token sealed by v1; only v1 can open it.
- Razorpay's webhook points at v1 (`https://pouchwale-mini-v1.onrender.com/api/v1/payments/razorpay/webhook`).
- If v1 can't be reached, visitors get the usual "try again" message and Your orders shows the orders on that device.

## Security and encryption

### Review fixes (21 Dec 2026, evening)

- **Payments:** before an order or extra payment is marked paid, Razorpay is asked about the payment: it must belong to our Razorpay order, be the exact amount in INR, and be captured (an authorized payment is captured then). Otherwise the order stays pending and the webhook finishes it. Money paid on a withdrawn extra-payment request is recorded with a "refund or keep" note. A cancelled order that gets paid sends no "order confirmed" WhatsApp.
- **Artwork:** pieces are write-once; at most 400 pieces an hour per visitor (also counted in memory on the live site); bodies need a Content-Length and are cut off past 4 MB while streaming; browser uploads must carry an Origin. Artwork passes name the order's mobile, so changing the mobile ends old passes; a repeat demo order gets no pass.
- **IPv6** visitors are counted per /64 in every per-IP limit.
- **OTP:** limits per number, per IP and for the shop (see Settings). A login proof signs in once. Sample kit requests are capped at `LEADS_PER_MOBILE` (default 2) per number and `LEADS_PER_DAY` (default 100) per kind a day.
- **v1 shop** stays closed when `LIVE_SITE_URL` is missing; opening it takes `V1_PUBLIC_SHOP=true`.
- **Admins:** switching on two-step login needs the password; at most 5 two-step codes and 5 password checks per 10 minutes per account; resetting an admin's password or two-step login revokes their API keys; a superadmin's key can only be revoked by a superadmin or its maker; `/admin/preview?to=` only goes to this site.
- **API keys** stop while their admin must change a password or set up required two-step login; 600 calls per 10 minutes per key; reads logged once a minute per key and address.
- **Audit:** artwork downloads and test SMS/WhatsApp sends are logged; customer and order details in the log are hidden from roles that can't see them.
- **First-admin setup** in production needs `ADMIN_SETUP_TOKEN` (16+ characters) typed into the form; without it set, setup stays closed. The setup page shows nothing once an admin exists.
- **Database TLS:** a database host other than local, Render's internal name or `*.render.com` gets TLS with the certificate checked (`DATABASE_SSL=no-verify` or `false` to change that, or `sslmode` in the URL).
- **Start-up:** `LIVE_SOURCE_URL` / `LIVE_SITE_URL` must be https in production; reused secrets are reported in the log.

### Customer logins and demo orders (21 Dec 2026)

- Customer logins (Your orders) are rows in `customer_sessions`; the cookie is a signed token naming the row. A login counts only while its row is open, so Log out and **Admin → Customers → a customer → Sign out everywhere** end it at once, on the live website too (logout goes over the bridge). Logins made before this change no longer count: those customers sign in again.
- Orders record `phone_verified`. With demo orders on (no SMS keys), the phone check proves nothing, so such orders: are limited to 3 per IP an hour, 2 per mobile a day and `DEMO_ORDERS_PER_DAY` (default 30) for the whole shop; get no automatic WhatsApp updates; can't change an existing customer's name or email. The order page says "Mobile not checked by OTP".
- A sample kit is marked phone-verified only when the server saw a real OTP proof (it used to trust the form).

### Hardening (21 Dec 2026)

- **v1's shop is closed for real:** every shop action and artwork upload on v1 runs only for calls through the sealed
  bridge, or for a signed-in admin (with two-step login done) trying the shop there. A fake admin cookie gets nothing.
- **Visitor IP:** only `CF-Connecting-IP` (set by Cloudflare, can't be faked), never `True-Client-IP`.
- **OTP:** per number, 4 codes per 10 minutes and 10 a day; 10 wrong guesses an hour and 20 a day, across codes.
- **Artwork:** a paid order may store up to 150 MB per design and 600 MB in all (`ARTWORK_ORDER_MB_MAX`); an unpaid
  demo order 25 MB (`ARTWORK_DEMO_ORDER_MB`); one IP 800 MB a day (`ARTWORK_IP_MB_PER_DAY`). Uploads still arriving
  count toward the database ceiling.
- **Admins:** a starting or reset password must be changed before anything else (and before two-step login can be
  set up). Only superadmins can reset someone's password or two-step login. Sessions end after 12 hours unused
  (7 days at most).
- **Admin login from a new browser** needs more than the password: the authenticator app's code, or else an 8-digit code
  emailed to that admin (10 minutes, 5 tries, one browser, once). They are also emailed that a new browser logged in.
  Not asked of an admin whose two-step login a superadmin removed, or while the shop has no email set up. A browser is
  known for 60 days after its last login, until the password or two-step login changes (`src/server/admin-device.ts`).
- **Blocking an admin's login on purpose:** a known browser counts its own tries (10 / 10 min), so strangers' wrong tries
  don't lock the admin out there. New browsers: 20 / 10 min per IP, 8 per IP and email, 20 / 10 min and 200 a day per email.
- **Floods** (`src/server/flood.ts`, on each site, in memory): 300 pages and data calls a minute per connection
  (`PAGES_PER_VISITOR`; 4 times that for the admin panel and the API), then a 429. When the server falls behind
  (`BUSY_AFTER_MS`, 150), it halves how many new shop visits it lets in, then raises it slowly; the others get a tiny 503
  page that retries after 5 s; orders, payments, signed-in customers and
  the admin go through. Razorpay messages over 1 MB and WhatsApp ones over 4 MB are refused unread. A flood from thousands
  of addresses needs Cloudflare in front of the shop as well.
- **API keys:** expire after 90 days (keys made earlier got 90 days from this change), stop working when the admin
  who made them is disabled or deleted, read only what that admin can still see, and every read is written to the
  audit log (`apikey.read`). Customer staff notes are not in the API.
- **Live site pictures:** ids v1 doesn't know are remembered for 10 minutes, at most 120 picture fetches per visitor
  a minute, 15 s timeout.
- **Public content feed** no longer names the admin who published.
- Not done: nonce-based script rules. Next.js can't put a nonce on pre-rendered page shells, which this site uses,
  so inline scripts stay allowed (everything else in the policy is strict).

- **In transit:** both sites are HTTPS only. Render redirects http:// to https://, and the site tells browsers, through HSTS, to use only HTTPS for 2 years. The API, the Razorpay webhook and the live-site sync all travel over HTTPS.
- **Headers on every answer:**
  - no MIME sniffing
  - no framing by other sites
  - a strict referrer policy
  - camera, microphone and location turned off
  - the server no longer names its framework
- **Passwords:** admin passwords are stored only as scrypt hashes.
- **Sessions and API keys:** stored only as SHA-256 hashes of random tokens. A copy of the database can't be used to log in or call the API.
- **Provider keys:** Razorpay, 2Factor, MSG91, Fast2SMS and miniOrange secrets are encrypted with AES-256-GCM before they're saved. The key comes from `SETTINGS_SECRET` in the environment, never from the database.
- **Customer and OTP tokens:** the customer login cookie and the OTP tokens are sealed with AES-256-GCM. The browser can't read the mobile number inside them or change it. They're httpOnly, Secure and SameSite=Lax.
- **Payments:** a payment counts only after the Razorpay signature checks out, and webhooks need the HMAC signature. Card and UPI details never reach this server.
- **Database:** the replica talks to Postgres over Render's private network. External connection strings use TLS.

## Email

Admin → Payments, OTP & email → Team email. Sent over **SMTP** (any provider), a **Google Workspace** mailbox, or **Resend**.
With "If it fails, send with Resend" on and a Resend key saved, an email SMTP or Google can't send goes out with Resend,
and the log says why the main sender failed (`email sent with the backup, the main sender failed`).

- SMTP is always encrypted (TLS on 465/2465, required STARTTLS on 587/2525/2587). The password is stored encrypted, and must
  be typed again when the server or username changes, so a saved password can't be sent to another server.
- **Render's free servers block ports 25, 465 and 587.** Use port 2525 if the provider has it, or a paid Render plan.
  Google only offers 465/587, so on a free server every email waits for it to fail and then goes out with the backup.
- "Send a test email" tries the main sender and the backup separately and reports each.
- **Razorpay problems** (`src/server/payment-alerts.ts`): people ticked for "Razorpay problem" in Admin → Team emails get an email when a
  payment fails, can't be confirmed (after waiting a minute for the webhook) or doesn't match; when money comes in for something cancelled;
  for `refund.failed` and `payment.dispute.created`; and when Razorpay can't be reached or refuses the keys (also checked every 5 minutes, two
  misses in a row, with an email when it is back). One email per payment, one an hour for shop-wide problems, at most 40 an hour from visitors.
  Add the events refund.processed (the customer's refund email), refund.failed and payment.dispute.created to the webhook in Razorpay. Nobody gets them until someone is ticked.
- **Automatic steps** (`src/lib/pipeline.ts`, `src/server/pipeline.ts`): approving the artwork saves when the order moves to In production and
  Quality checked (10 am, working days set in Prices & sizes) and to Dispatched (6 pm on the last working day). A timer on v1 calls
  `POST /api/v1/pipeline` on its own address every 5 minutes; after a sleep or a restart it catches up. Hold on the order page stops them. Each
  working morning the people ticked for "Dispatch reminder" get one email about orders that are due, on hold, late or without an AWB number.
  On Render's free plan v1 sleeps without visitors, so steps and the morning email then wait until it is woken.
- **Customer emails** (Admin → Customer emails): which emails a customer gets as the order moves along, with the wording, the moving picture and a preview of
  each (`src/lib/customer-emails.ts` lays them out, `src/server/customer-mail.ts` sends them). The coloured boxes are made from the text itself.
  The picture is drawn by `src/lib/email-picture.ts`, in the browser for the editor and as a GIF on the server, which is kept in `email_pictures`
  and drawn again when it changes. If it can't be made, the email goes with its headline as words. All are on to start with. Only orders with an email address get them, and never an unpaid order whose
  mobile was not checked by OTP. Each one is listed on its order, where the ones that also exist for WhatsApp can be sent by hand.
- **Reminders** (`src/server/reminders.ts`, on the same 5-minute timer): payment failed (15 minutes later, once), and artwork not sent or design not
  answered (after 2 days, again 3 days later, then no more). Nothing is sent for something that has waited over 14 days.
- **Fixed team emails:** people ticked for "New order" also hear when an order is cancelled or an extra payment comes in.
- **Order confirmation PDF:** once an order is paid, the customer's confirmation email carries a PDF of it (`src/server/order-pdf.ts`). Words and colours: Admin → Order PDF, with a live preview (`POST /api/v1/admin/order-pdf`, sample order); logo and stamp: Logo & company details (PNG or
  JPEG; other types fall back to the built-in logo). Fonts are in `assets/pdf`. If the PDF can't be made, the email goes without it and the log says `order confirmation PDF not made`.
- **Artwork approved PDF:** attached to the artwork approved email unless "Attach the approval PDF" is unticked in Admin → Customer emails.
  It lists the approved designs and files, without prices. Words: Admin → Order PDF → Artwork approved PDF; colours: those of the order PDF.
- **Sample kit PDF:** attached to the "we have your request" email (`src/server/kit-pdf.ts`; both PDFs are drawn with `src/server/pdf-pouch.ts`).
  Words and colours: Admin → Sample kit PDF, with the same live preview; what is in the kit comes from Slide 2 of the website.

## GST invoices

Admin → **Invoices** and **Invoice setup** (`src/server/invoices.ts`; the arithmetic is in `src/lib/invoice.ts`, the page in `src/server/invoice-pdf.ts`).

- When every variant of an order is done in Pouching, a draft is made and the people ticked for **Invoices** in Team emails are told. Older orders get theirs by hand under *No invoice yet*.
- The **Accountant** role sees only these two screens. They correct names, GSTIN, HSN codes and quantities, send the draft back to the team with a note, or approve it. Prices and GST rates always come from the order.
- Approving gives the next number of the financial year (the counter is locked, so there are no gaps), freezes the document and emails the PDF to the customer, who can also download it in Your orders. A database trigger refuses any later change or deletion: corrections are credit notes.
- Deliveries in the state of the company GSTIN get CGST + SGST, others IGST. The place of supply starts as the state of the delivery pincode.
- Nothing can be approved until the company name, address, GSTIN and HSN code are filled in. Dispatch is warned about a missing invoice, never blocked.
- The monthly Excel file (B2B, B2C, credit notes, HSN totals, numbers used) is for the GST return.
- Government e-invoices (IRN and QR code): with the login saved in Invoice setup (`src/server/gst-portal.ts`, through Sandbox.co.in), an invoice or credit note for a customer with a GSTIN is registered while it is approved, then emailed. Refused: it is not approved and the number is not used. No answer: it is approved, and asked again every few minutes for 3 days. Invoices to customers without a GSTIN are not registered; they are in the monthly Excel file for GSTR-1.
- Without that login, invoices for customers with a GSTIN are made in the company's own accounts: the accountant uploads the PDF on the draft with its number and date (`src/server/own-invoice.ts`), and the site emails it and shows it in Your orders. Their credit notes are uploaded the same way. Such a document has `own` set and no `seq`, its PDF is in `invoice_files`, and a wrong number, date or PDF can be replaced (audited). Its number may not look like the website's own number format.
- Credit notes move no money: refunds are made in the Razorpay dashboard.

## API v1

| Endpoint | Access |
|---|---|
| `GET /api/v1/health` | public |
| `GET /api/v1/catalog` | public: products, finishes, sizes, quantities, company, rules, prices |
| `GET /api/v1/content`, `/media/{id}` | public: the website text and uploaded images |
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

## Pincode directory

Checkout and the sample kit form ask for the pincode first and fill in the city from it.

- The city comes from our own `pincodes` table (one row per pincode: city = the district most of its post offices share,
  state), loaded in Admin → Payments, OTP & email → Pincode directory. Pincodes not in it fall back to India Post's
  public service (api.postalpincode.in). The live website asks v1 over the bridge (`lookupPincode`).
- Source: All India Pincode Directory (Department of Posts) on data.gov.in, Government Open Data Licence – India.
  **Update now** downloads it with the admin's free data.gov.in API key (stored encrypted) in the background; **Upload
  CSV** reads the same file in the admin's browser and sends only pincode, city and state.
- A new list replaces the old one in one transaction, and only if it is complete (at least 15,000 pincodes and 95% of
  the post offices downloaded). The card shows "Update due" after 30 days, or "New list available" when data.gov.in
  says its list is newer than ours.
- Towns: each pincode also keeps the town of its main post office and whether it lies inside its city (same first
  three digits as the city's head post office and a 0 fourth digit). Town pincodes fill in the town with the district
  as a second tap choice (382715 → Kadi · Mehsana); city pincodes fill in the city (380009 → Ahmedabad). District
  names become everyday city names at lookup (Bengaluru Urban → Bengaluru, Delhi districts → Delhi).
