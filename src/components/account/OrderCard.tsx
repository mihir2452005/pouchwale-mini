"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, RotateCcw, Timer } from "lucide-react";
import { useCart, type DemoOrder } from "@/store/cart";
import { openCart } from "@/store/ui";
import { addWorkingDays, approvalDeadline, endOfDayIndia, fmtDate, inr } from "@/lib/catalog";
import { DEFAULT_WORKDAYS, weekdaysText } from "@/lib/holidays";
import { workingDayNumber, workingDaysBetween } from "@/lib/pipeline";
import { holidayDay } from "@/lib/holidays";
import Countdown, { shortLeft, useNow } from "./Countdown";
import { useContent, useFill, useNames, useRules } from "@/content/SiteProvider";
import { trackOrder } from "@/app/actions";

const EASE = [0.22, 1, 0.36, 1] as const;
export type Tracking = NonNullable<Awaited<ReturnType<typeof trackOrder>>>;
/** Order status (Admin → Orders) → which of the five tracker stages is reached. */
const STAGE_OF: Record<string, number> = {
  placed: 0, artwork_pending: 0, artwork_approved: 1, in_production: 2, quality_check: 3, dispatched: 4, delivered: 4,
};

/** One order: what was bought, reorder, and its tracking, opened in place instead of on another page. */
export default function OrderCard({ order, defaultOpen = false, tracking: given, placedLine, badge, stageLabel, hideCancelled = false, children }: {
  order: DemoOrder; defaultOpen?: boolean;
  /** Your orders: the status is already known from the server, so it isn't fetched again */
  tracking?: Omit<Tracking, "code">;
  /** replaces the "Placed … · Paid …" line */
  placedLine?: string;
  /** replaces the stage name beside the order number (e.g. when the order isn't paid yet) */
  stageLabel?: string;
  /** shown beside the order number, e.g. "Payment due" */
  badge?: ReactNode;
  /** show nothing once the server says the order was cancelled */
  hideCancelled?: boolean;
  /** more detail, shown under the tracker when the card is open */
  children?: ReactNode;
}) {
  const { add } = useCart();
  // stage names and notes from Admin → Website content → Order tracking
  const { tracking } = useContent();
  const fill = useFill();
  const { dispatchDays: DISPATCH_WORKING_DAYS, approvalDays } = useRules();
  const tick = useNow();
  const { describe } = useNames();
  const STAGES = tracking.stages.map(s => ({ title: fill(s.title), body: fill(s.body) }));
  const [open, setOpen] = useState(defaultOpen);
  // the extra detail (e.g. the artwork upload) stays mounted once opened, so "Hide" never cuts off a file being sent
  const [shown, setShown] = useState(defaultOpen);
  const [now] = useState(() => Date.now());
  // live status from the server, refreshed whenever the tracker is opened
  const [fetched, setLive] = useState<Tracking | null>(null);
  const live = given ?? fetched;
  useEffect(() => {
    if (given) return;
    let gone = false;
    trackOrder({ code: order.id, mobile: order.mobile }).then(t => { if (!gone && t) setLive(t); });
    return () => { gone = true; };
  }, [order.id, order.mobile, open, given]);
  const cancelled = live?.status === "cancelled";
  // "Payment received" is ticked only once the payment is verified; an unpaid order that hasn't moved on ticks nothing yet
  const unpaid = !!live?.paymentStatus && live.paymentStatus !== "paid";
  const reached = STAGE_OF[live?.status ?? "placed"] ?? 0;
  const CURRENT = unpaid && reached === 0 ? -1 : reached;
  // the quality check is only a step of orders approved before the production stages existed
  const shownStages = STAGES.map((s, i) => ({ ...s, i })).filter(s => s.i !== 3 || live?.quality);
  const progress = Math.max(shownStages.findIndex(s => s.i === CURRENT), 0) / (shownStages.length - 1);
  const placedAt = new Date(order.placedAt);
  // the dispatch clock only starts once the artwork is approved
  const approved = live?.approvedAt ? new Date(live.approvedAt) : null;
  // the date promised at approval; orders approved before it was saved count from the approval day
  const dueBy = live?.dispatchDueAt ? new Date(live.dispatchDueAt) : approved && endOfDayIndia(addWorkingDays(approved, DISPATCH_WORKING_DAYS));
  const guaranteed = live?.guaranteed ?? null;
  // the AWB number can be entered a day early, so only the status says the order has left
  const shipped = live?.status === "dispatched" || live?.status === "delivered";
  // before approval: the last day to approve for the guaranteed dispatch time
  const deadline = approvalDeadline(placedAt, approvalDays);
  const counting = !!dueBy && !cancelled && !shipped;
  const timer = live?.timer;
  const stoppedAt = counting && timer?.stoppedAt ? new Date(timer.stoppedAt) : undefined;
  const overdue = counting && !stoppedAt && tick >= dueBy!.getTime();
  const today = dueBy ? workingDayNumber(timer?.left ?? workingDaysBetween(new Date(tick || now), dueBy), DISPATCH_WORKING_DAYS) : 1;
  const used = overdue ? DISPATCH_WORKING_DAYS : today - 1;

  if (hideCancelled && cancelled) return null;

  const reorder = () => { order.items.forEach(it => add(it, it.artworkName)); openCart(); };

  return (
    <article className="stamp overflow-hidden">
      <div className="grid gap-5 p-6 md:grid-cols-[1fr_auto] md:items-center md:p-8">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-3">
            <span className="h-display text-[30px]">{fetched?.code ?? order.id}</span>
            <span className={`chip ${cancelled ? "!bg-white" : "!bg-yellow"}`}>{cancelled ? tracking.cancelled : stageLabel ?? (CURRENT < 0 ? tracking.notPaid : STAGES[CURRENT].title)}</span>
            {badge}
            {counting && tick > 0 && (
              <span className={`chip gap-1.5 ${guaranteed === false || stoppedAt ? "!bg-white" : "!bg-pink text-white"}`}>
                <Timer size={14} strokeWidth={2.6} aria-hidden />{stoppedAt ? tracking.pausedBadge : overdue ? tracking.dueBadge : fill(tracking.leftBadge, { time: shortLeft(dueBy!.getTime(), tick) })}
              </span>
            )}
          </p>
          <p className="mt-3 text-[16px] font-bold">{order.items.map(describe).join(" + ")}</p>
          <p className="meta mt-1">
            {placedLine ?? fill(unpaid ? tracking.placedUnpaid : tracking.placed, { date: placedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }), total: inr(order.total) })}
            {!cancelled && !shipped && (stoppedAt ? tracking.pausedLine : dueBy ? fill(tracking.dueBy, { date: fmtDate(dueBy) }) : fill(tracking.dueAfter))}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={reorder} className="btn btn-outline"><RotateCcw size={16} strokeWidth={2.4} aria-hidden /> {tracking.reorder}</button>
          <button type="button" onClick={() => { setOpen(o => !o); setShown(true); }} aria-expanded={open} aria-controls={`track-${order.id}`} className="btn btn-ink">
            {open ? tracking.hide : tracking.track}
            <ChevronDown size={16} strokeWidth={2.4} aria-hidden className={`transition-transform duration-300 ease-pw ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={`track-${order.id}`} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE }} className="overflow-hidden">
            <div className="grid gap-8 border-t-2 border-ink bg-yellow-tint p-6 md:p-8 lg:grid-cols-[1.3fr_1fr] lg:gap-12">
              <ol className={`relative self-start space-y-6 ${cancelled ? "opacity-40" : ""}`}>
                <span aria-hidden className="absolute bottom-4 left-[14px] top-4 w-[3px] bg-ink/20" />
                <motion.span aria-hidden className="absolute bottom-4 left-[14px] top-4 w-[3px] origin-top bg-pink"
                  initial={{ scaleY: 0 }} animate={{ scaleY: progress }} transition={{ duration: 0.9, delay: 0.2, ease: EASE }} />
                {shownStages.map((s, i) => {
                  const done = s.i <= CURRENT;
                  return (
                    <motion.li key={s.title} aria-current={s.i === CURRENT ? "step" : undefined} className="relative flex gap-4"
                      initial={{ x: -12, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.4, delay: 0.1 + i * 0.07, ease: EASE }}>
                      <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-extrabold border-2 ${done ? "border-ink bg-pink text-white" : "border-ink bg-white text-ink"}`}>
                        {done ? <Check size={15} strokeWidth={3} aria-hidden /> : i + 1}
                      </span>
                      <div className="pt-1">
                        <p className={`text-[16px] font-extrabold uppercase leading-tight tracking-[0.02em] ${done ? "" : "text-fg2"}`}>{s.title}</p>
                        <p className="meta mt-1">{s.body}</p>
                      </div>
                    </motion.li>
                  );
                })}
              </ol>

              <div className="stamp self-start p-6 md:p-8">
                {cancelled ? (
                  <p className="pw-h3">{tracking.cancelledTitle}</p>
                ) : live && shipped ? (
                  // dispatched: no countdown any more, with or without an AWB number
                  <>
                    {(live.awb || live.courier) && (
                      <div className="mb-5 border-b-2 border-ink pb-5">
                        <p className="eyebrow">{tracking.dispatchedWith}</p>
                        <p className="pw-h2 mt-2">{live.courier || tracking.courier}</p>
                        {live.awb && <p className="mt-3 text-[16px] font-bold">{tracking.awb} <span className="tabular-nums">{live.awb}</span></p>}
                      </div>
                    )}
                    <p className="pw-h3">{live.status === "delivered" ? tracking.deliveredTitle : tracking.onTheWayTitle}</p>
                    {!live.awb && live.status !== "delivered" && <p className="mt-3 text-[15px] font-semibold leading-[1.6]">{tracking.awbSoon}</p>}
                  </>
                ) : dueBy && approved ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="eyebrow">{tracking.dispatchBy}</p>
                      {guaranteed !== null && <span className={`chip ${guaranteed ? "!bg-pink text-white" : "!bg-white"}`}>{guaranteed ? tracking.guaranteed : tracking.estimated}</span>}
                    </div>
                    <p className="pw-h2 mt-2">{stoppedAt ? tracking.pausedTitle : fmtDate(dueBy)}</p>
                    {stoppedAt && <p className="mt-3 text-[15px] font-semibold leading-[1.6]">{fill(tracking.pausedNote)}</p>}
                    <p className="eyebrow mt-5">{tracking.countdown}</p>
                    <div className="mt-2"><Countdown to={dueBy} units={tracking.units} overText={tracking.overdue} label={tracking.countdown} stoppedAt={stoppedAt} /></div>
                    {guaranteed === false && <p className="meta mt-3">{fill(tracking.lateApproval)}</p>}
                    {/* a date picked by the team is not counted in the promised days */}
                    {!timer?.edited && <><div className="mt-6 flex gap-1" role="img" aria-label={fill(tracking.workingDay, { n: today })}>
                      {Array.from({ length: DISPATCH_WORKING_DAYS }, (_, i) => (
                        <motion.span key={i} className={`h-3 flex-1 rounded-full border-2 border-ink ${i < used ? "bg-ink" : i === used ? "bg-pink" : "bg-white"}`}
                          initial={{ scaleY: 0.3, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ duration: 0.3, delay: 0.3 + i * 0.04, ease: EASE }} />
                      ))}
                    </div>
                    <p className="mt-2 text-[14px] font-semibold tabular-nums">{fill(tracking.workingDay, { n: today })}</p></>}
                    <p className="mt-5 border-t-2 border-ink pt-5 text-[15px] font-semibold leading-[1.6]">
                      {timer?.edited ? fill(tracking.editedNote) : fill(tracking.clockNote, { date: fmtDate(approved), weekdays: weekdaysText(timer?.workdays ?? DEFAULT_WORKDAYS) })}
                    </p>
                    {!!timer?.holidays.length && !timer.edited && <p className="meta mt-3">{fill(tracking.holidaysNote, { holidays: timer.holidays.map(h => `${fmtDate(holidayDay(h.date))} (${h.name})`).join(", ") })}</p>}
                    {!!timer?.pausedDays && !timer.edited && <p className="meta mt-3">{fill(tracking.movedNote, { n: timer.pausedDays === 1 ? tracking.pausedDay : fill(tracking.pausedDays, { n: timer.pausedDays }) })}</p>}
                  </>
                ) : (
                  <>
                    <p className="eyebrow">{tracking.dispatchBy}</p>
                    <p className="pw-h3 mt-2">{fill(tracking.waitingTitle)}</p>
                    <p className="mt-5 border-t-2 border-ink pt-5 text-[15px] font-semibold leading-[1.6]">
                      {fill(tracking.waitingNote)}
                    </p>
                    {live && reached === 0 && !["pending", "failed"].includes(live.paymentStatus) && tick > 0 && (
                      // the clock stands at 0 until the artwork is approved; then it counts down to the dispatch date
                      <div className="mt-5 border-t-2 border-ink pt-5">
                        <p className="text-[16px] font-extrabold">{fill(tracking.clockStarts)}</p>
                        <div className="mt-3"><Countdown to={null} units={tracking.units} overText="" label={fill(tracking.clockStarts)} /></div>
                        <p className="meta mt-3">{fill(tick < deadline.getTime() ? tracking.approveByNote : tracking.windowPassed)}</p>
                      </div>
                    )}
                  </>
                )}
                {tracking.demoNote && <p className="meta mt-3">{tracking.demoNote}</p>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {children && shown && (
        <motion.div initial={defaultOpen ? false : { height: 0, opacity: 0 }} animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.45, ease: EASE }} className="overflow-hidden" inert={!open}>
          <div className="border-t-2 border-ink p-6 md:p-8">{children}</div>
        </motion.div>
      )}
    </article>
  );
}
