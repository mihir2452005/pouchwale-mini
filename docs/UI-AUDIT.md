# UI audit — Refactoring UI pass

Scope: every route (`/`, `/shop`, `/configure`, `/cart`, `/checkout`, `/track`, `/account`, `/help`, `/about`, `/contact`),
header and footer, at 1280 px and 390 px. The PouchWale brand system (four flat brand colours, ink borders,
hard offset shadows, Mada/Mulish, ALL-CAPS display type) is kept. This pass fixes how it is applied, not the brand itself.

## Score before: 3/10 (2 of 8 diagnostic checks passed)

| Check | Before | Finding |
|---|---|---|
| Hierarchy survives the blur test | Fail | Step numbers (200 px) out-shout step titles. The hero has four floating chips plus a caption around the product. A 9-day counter, heading, 9 circles, 5 labels and 3 cards all compete in one screen |
| Works in grayscale | Fail | Pink eyebrows on every section carry hierarchy that size and spacing should carry |
| Enough white space | Pass | Section padding is generous |
| Labels de-emphasised | Fail | Review table, cart and track show labels and values at the same size and weight |
| Spacing and type on a scale | Fail | Off-scale text sizes 11/13/15/17/19/21/22/26 px, 9 px chip padding, 10 px button gap, 56 px gaps |
| Text width constrained | Pass | Body copy is mostly capped at 520–640 px |
| Contrast | Fail | 14 px pink-shade eyebrows on yellow (~3.2:1). 13–16 px white text on blue/pink panels |
| Shadows match elevation | Fail | Every card, chip, button, list item and FAQ row has an 8 px hard shadow, so nothing reads as raised |

## Generic / "AI template" patterns removed

- Eyebrow + two-line headline + three icon-in-a-circle cards, repeated in five sections (promise rules, pillars, about facts, contact, path steps)
- Infinite marquee strip repeating the hero facts
- Floating chips orbiting the hero product
- Developer notes in customer copy ("Phase 1", "Placeholder until…", "Demo: …") on almost every page. These now live in one staging bar
- Full-height coloured hero blocks on utility pages (cart, checkout, account, track)
- A dashed camera placeholder where the product should be. The 3D pouch is used instead

## Systems introduced

- **Type scale**: 12 · 14 · 16 · 18 · 20 · 24 · 30 · 36 · 48 · 60 · 72 · 96 px. Display sizes `pw-mega` / `pw-h1` / `pw-h2` / `pw-h3` / `pw-h4`
- **Text colours**: ink for primary text, `fg2` (#4A4A4A) for secondary. White-on-colour only at 20 px bold or larger
- **Elevation**: `stamp` (6 px, interactive cards and panels), `shadow-pw-md` (4 px, buttons), `shadow-pw-lg` (8 px, hero media only). Nested and list items get a border only
- **Spacing**: 4/8/16/24/32/48/64/96/128. Section rhythm is `py-24 md:py-32`
- **Page headers**: a large colour hero for marketing pages; a compact white header for task pages

## Page-by-page changes

- **Home**: one hero CTA plus a text link; a facts row instead of floating chips; How it works keeps the pinned horizontal scroll with smaller step numbers; a single promise section; the ±200 rule as a live scroll demo; a closing CTA
- **Shop and home products**: one shared `ProductCard` and `FinishToggle`. Labels in `.meta`, values in bold
- **Configurator**: a compact page title; a 6-segment progress bar instead of wrapping chips; choice cards on one type size; a review `dl` with muted labels and an emphasised total; the caption moved off the blue panel (it was 12 px white on blue)
- **Cart and checkout**: compact headers; line items as a ruled list instead of stacked shadow cards; one raised summary card; checkout steps are flat panels; the pay button says what is missing instead of being silently disabled
- **Track and account**: smaller step dots with a hairline track; a yellow "Dispatch by" card replaces 12 px yellow text on blue; orders as a ruled list
- **Help**: a two-column layout with a sticky contact column; the FAQ is a ruled list, not ten shadow cards
- **About and contact**: icon-circle cards replaced by ruled typographic columns; certifications as plain text; the lone centred button became a closing CTA band
- **Footer**: column labels switched from yellow-on-pink (about 2:1) to ink

## Score after: 9/10 (7 of 8 checks pass)

| Check | After |
|---|---|
| Hierarchy survives the blur test | Pass |
| Works in grayscale | Pass. Eyebrows are ink or `fg2`, not pink |
| Enough white space | Pass |
| Labels de-emphasised | Pass |
| Spacing and type on a scale | Pass. No 11/13/15/17/19/22 px text left; spacing uses 4/8/12/16/24/32/48/64/96 |
| Text width constrained | Pass |
| Contrast | Pass for body text. White on brand colour appears only at 20 px bold or larger (WCAG large-text 3:1) |
| Shadows match elevation | **Partial**. The brand's hard offset shadows are kept on buttons, raised cards and hero media. That is a brand rule, not a Refactoring UI one |

What would take it to 10: real pouch photography in place of the 3D placeholder, the real logo files, and final legal copy (cancellation rule, FAQ answers).

Verified at 1280 px and 390 px in headless Chromium: the full purchase flow (configure → cart → checkout → track) ran with no console errors. `tsc`, `eslint` and `next build` are clean.
