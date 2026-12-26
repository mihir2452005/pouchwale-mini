# Automatic order steps: design and plan

**Why:** after the artwork is approved, the team moved every order by hand and nobody was warned about late ones.
**Decided by the owner (26 Dec 2026):** In production, Quality checked and Dispatched all move by themselves.

## What happens
- Approving the artwork saves the planned times on the order, next to the promised date: In production on working day 1
  at 10 am, Quality checked on day 7 at 10 am, Dispatched on the last day (9) at 6 pm, India time, Monday to Saturday.
- The first two days are set in Admin, Prices & sizes. Orders already approved keep the times they were given.
- A step only moves an order forward. If several are due (the server was asleep), all go in the history and the
  customer is told only about the newest.
- Dispatched with no AWB number: the customer reads that it will be shared soon, and is told again once it is entered.
- **Hold** stops the steps of one order; **Continue** moves the steps still to come later by the working days it was
  held. The promised date never changes. Moving an order back by hand, or reopening it, also holds it.
- One email each working morning (from 10 am) to the team: going out today and next, on hold, late, sent without AWB.
  Nothing to report, no email. Until someone is ticked for it, it goes to whoever gets the new order emails.

## Not included
Delivered stays by hand (no courier connection). Orders approved before this stay by hand. No public holidays.

## Approaches
1. Planned times saved on the order (chosen): shown before they happen, can be held, not changed by later settings.
2. Work the stage out from the date on every page: no job needed, but no history, emails or hold.
3. An outside scheduler: one more account and secret for something the server can do itself.

## Plan
1. `src/lib/pipeline.ts`: planned times, what is due, moving the plan later. Tested on its own.
2. Migration 0023, `quality_check` status, `src/server/pipeline.ts`, `POST /api/v1/pipeline` (only this server's own timer).
3. Admin: Automatic steps card, chips in the list, the two days, Dispatch reminder tick. Tracker: Quality checked.
4. Test on a copy: full run, Hold, moved back, cancelled, two servers at once, no AWB, older orders, sleeping server.
