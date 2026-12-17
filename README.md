# Pouchwale Mini — storefront (Phase 1 prototype)

The customer-facing shop from the *Pouchwale Mini Roadmap* (5 Dec 2026): order custom-printed pouches online,
approve artwork, dispatched in 9 working days.

Built on the roadmap's stack: **Next.js 16 + React 19 + TypeScript + Tailwind CSS 4**, **Framer Motion** for UI motion,
**Three.js + React Three Fiber** for the 3D pouch, plus **GSAP + ScrollTrigger** and **Locomotive Scroll v5** (Lenis)
for scroll-driven animation. Theme: PouchWale design system (Mada/Mulish, yellow · pink · blue · orange, ink borders, hard shadows).

```powershell
npm install
npm run dev      # http://localhost:3000
npm run build
```

## Pages

| Route | What it does |
|---|---|
| `/` | Home: 3D hero that turns as you scroll, pinned horizontal "how it works" (6 steps), 9-day promise counter, ±200 rule, matte vs gloss |
| `/shop` | Both products with live 3D preview and finish toggle |
| `/configure` | Step-by-step configurator: pouch → finish → size → quantity → artwork (shows on the 3D pouch) → review; instant server price |
| `/cart`, `/checkout` | Server re-pricing, mobile + OTP login, delivery, the 4 required acknowledgements, Razorpay placeholder |
| `/track` | Order timeline and the 9-working-day "dispatch by" date |
| `/account` | OTP login, orders, one-click reorder at today's price |
| `/help`, `/about`, `/contact` | FAQ, company, contact |

## Where things live

- `src/lib/catalog.ts` — products, finishes, sizes, quantities, working-day helper (moves to the database + admin panel in Phase 3)
- `src/lib/pricing.ts` — **server-only** pricing; `src/app/actions.ts` — Server Functions (`getQuote`, `quoteCart`, `placeDemoOrder`)
- `src/components/SmoothScroll.tsx` — Locomotive Scroll running on the GSAP ticker, synced with ScrollTrigger
- `src/components/motion.ts` — `useReveals()` scroll reveals (`data-reveal="up|lines|stagger|pop|wipe"`)
- `src/components/Pouch3D.tsx` — procedural 3D stand-up pouch (zipper, matte/gloss material, size scaling, artwork texture, 2D fallback)
- `src/components/home/*` — home page sections

All motion is switched off for users who set "reduce motion".

## Placeholders — replace before launch

- **Prices**: `SAMPLE_PRICE_LIST` in `pricing.ts` is sample data. GST 18% and free shipping are assumptions.
- **Dimensions**: the 6 dimension records in `catalog.ts` are placeholders.
- **Logo**: `Logo.tsx` shows a labelled box (the wordmark is never re-typeset). Drop the real file into `/public`.
- **Product photos**: `PhotoSlot` boxes, waiting for real photos (no stock images).
- **Payments / OTP / orders**: staging demo only. No money is taken; OTP accepts any 6 digits; orders live in `localStorage`.
  Razorpay with server verification arrives in Phase 5, PostgreSQL + Prisma in Phase 2.
- **Working days**: Mon–Sat assumed until the holiday list is set (Phase 6).
