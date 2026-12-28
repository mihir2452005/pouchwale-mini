# Artwork approval, production orders and 5 production stages: design and plan

**Why:** the team approved the customer's own file, codes and POs were made by hand, and nobody could see which stage a
job was in.
**Decided by the owner (28 Dec 2026):** the designer remakes the artwork in the company format, only the customer
approves it, and everything after that starts by itself. What is not known yet is filled in from Admin.

## What happens
- The customer uploads. The artwork manager sends it to the designer, or asks the customer for a new file.
- The designer uploads the company-format version (PDF, JPG or PNG, 100 MB). Its pages are drawn in the browser, so the
  customer sees them in Your orders without downloading anything.
- The customer ticks "I have checked this design and approve it for printing" for each variant, or writes what to
  change. A change goes back to the designer, whose new version replaces the old one.
- Approving a variant gives it, in one step: an item code (DG 1001 onwards), a PO (26-27/1, back to 1 every 1 April,
  India time) with its 3 layers, and a place in Printing. The PO is emailed with a one-page job bag sheet.
- Printing, Lamination, Slitting, Pouching, Dispatch: one screen and one role each. A job is only on the screen of the
  stage it is in; Done sends it to the next one, and can be taken back until that one is done too.
- Approved variants start while others wait. The dispatch date is set when the last variant is approved.
- The customer sees Artwork approved, In production and Dispatched (once every variant has left), never the stages.

## Set in Admin
Production setup: material and micron of the 3 layers for Matte and Gloss (start at 12, 25, 75 with no material), next PO
number, and whether the team may record an approval given by phone (off). Team emails: designer and operations.
Item codes: how codes look. Roles: Designer, Printing, Lamination, Slitting, Pouching, Dispatch.

## Not included
Quality check stage. Courier connection. Orders approved before this keep their codes, one PO by hand and the automatic
steps by date.

## Approaches
1. One row per variant that carries its design state, PO and stage (chosen): each variant moves on its own.
2. More order statuses: simple, but variants of one order could not be at different stages.
3. A separate production system: a second login and a copy of every order to keep in step.

## Plan
1. Migration 0024 (`production_jobs`, `job_steps`, design files), roles, `src/lib/production.ts`.
2. `src/server/production.ts`: designer, approval, codes and POs in one transaction, stages. `job-bag-pdf.ts`.
3. Your orders: design pages, tick box, change box. Admin: Artwork tabs, stage screens, Production orders and setup.
4. Test on a copy: two variants, a change, undo, dispatch, each role, an old order, the PO email.
