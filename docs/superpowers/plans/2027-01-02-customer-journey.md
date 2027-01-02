# Customer journey: design and plan (2 Jan 2027)

**Goal:** Admin → Customers shows, for each customer, which step of the shop they reached, where they stopped, when they
were last seen and how long they used the site. Approved by the owner on 2 Jan 2027 ("Yes, link them").

## Design

- The shop reports the step on screen and the seconds it was really used (page visible, something touched in the last
  60 seconds). Steps in order: site, design, cart, mobile, address, confirm, pay, order. On the side: kit, account,
  policy, thanks.
- One row per visitor, visit and step in `journey_steps`. A visit ends after 30 minutes without anything.
- A visitor stays a random number until they verify a mobile, sign in, order or ask for a kit. Then `visitor_links`
  names the mobile, and the steps before it go to that customer too. Logging out ends the link.
- "Stopped at" is the furthest step since the last paid order; after an order only cart or later counts as shopping again.
- Active now: seen in the last 5 minutes. Inactive: not seen for 7 days (Admin can change the number). Otherwise: left.
- A switch in Admin → Customers, **off** at first: nothing is recorded or linked until the owner switches it on, after
  the new privacy and cookie wording is live.
- Rows older than 400 days are deleted, like the visit counts.

**Approaches:** our own table (picked: first-party, works through the live-to-v1 bridge); putting a mobile on the
anonymous `events` (mixes names into figures that are promised to be anonymous); an outside analytics company (the
cookie policy promises no third-party tracking).

## Tasks

1. `drizzle/0038_customer_journey.sql`, `schema.ts`, `src/lib/journey.ts` (pure rules) with tests in `tests/rules.test.ts`.
2. `src/server/journey.ts` (save, link, settings, queries), `/api/v1/journey`, the live-to-v1 queue in `visits.ts`.
3. `src/store/journey.ts`, `src/components/layout/JourneyTime.tsx`, the step of the checkout.
4. Linking: OTP, sign-in, order, kit, log out.
5. Admin: list columns and filters, the journey on a customer's page, the dashboard card, the switch, Excel.
6. Policy wording, also for texts saved in Admin; a note beside the mobile number.
7. `tests/site.test.ts`: from the live shop to Admin, switch off and on, a repeated batch, two customers on one browser.

## Worth checking

- A batch sent twice must not double the time. Steps that arrive out of order must not open a second visit.
- A browser without cookies must not repeat its report for ever.
- Two people on one browser; a customer who orders and comes back; a cancelled order; a customer with no journey.
