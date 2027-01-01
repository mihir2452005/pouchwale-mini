"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarClock, Pause, Play } from "lucide-react";
import { setDispatchDate, switchTimer } from "@/app/admin/actions";
import { useSave } from "./useSave";

const everyMinute = (cb: () => void) => { const t = setInterval(cb, 60000); return () => clearInterval(t); };
const minute = () => Math.floor(Date.now() / 60000) * 60000;

/** The dispatch timer of one order: stop it, start it again, or pick another date. The customer sees the same in Your orders. */
export function TimerCard({ id, canEdit, due, dueText, dueDate, left, edited, pausedDays, stopped, holidays, next, today }: {
  id: string; canEdit: boolean; due: string; dueText: string; dueDate: string; left: number; edited: boolean; pausedDays: number;
  stopped: { at: string; text: string; restart: string } | null; holidays: string[]; next: string; today: string;
}) {
  const { run, pending, Notice, clear } = useSave();
  const [open, setOpen] = useState<"stop" | "date" | null>(null);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const now = useSyncExternalStore(everyMinute, minute, () => 0);
  const ms = new Date(due).getTime() - (stopped ? new Date(stopped.at).getTime() : now);
  const late = !stopped && now > 0 && ms < 0;
  const show = (what: "stop" | "date" | null) => { clear(); setReason(""); setDate(dueDate < today ? next : dueDate); setOpen(what); };
  const time = stopped || now ? `${Math.floor(ms / 86400000)}d ${Math.floor(ms / 3600000) % 24}h left` : "";

  return (
    <div className="grid gap-4">
      <div className={`rounded-xl border-2 border-ink px-4 py-3 ${stopped ? "bg-yellow-tint" : late ? "bg-pink-tint" : "bg-blue-tint"}`}>
        <p className="text-[18px] font-extrabold">{stopped ? "Stopped" : `Dispatch by ${dueText}`}</p>
        <p className="mt-0.5 text-[15px] font-semibold">
          {stopped ? `Since ${stopped.text}, with ${time}.` : late ? "This date has passed." : [time, `${left} working day${left === 1 ? "" : "s"} after today`].filter(Boolean).join(" · ")}</p>
        {stopped && <p className="mt-0.5 text-[15px] font-semibold">Started today, the dispatch date is {stopped.restart}.</p>}
      </div>
      {(holidays.length > 0 || pausedDays > 0 || edited) && (
        <ul className="grid gap-1 text-[14px] font-semibold">
          {edited && <li>Date set by your team.</li>}
          {pausedDays > 0 && <li>Stopped for {pausedDays} working day{pausedDays === 1 ? "" : "s"} so far.</li>}
          {holidays.length > 0 && <li>Holidays not counted: {holidays.join("; ")}.</li>}
        </ul>
      )}
      <Notice />
      {canEdit && open && (
        <form className="grid gap-4" onSubmit={e => { e.preventDefault(); run(() => (open === "stop" ? switchTimer(id, false, reason) : setDispatchDate(id, { date, reason })), "", () => setOpen(null)); }}>
          {open === "date" && <label><span className="field-label">New dispatch date</span>
            <input type="date" className="field" value={date} min={today} onChange={e => setDate(e.target.value)} required disabled={pending} /></label>}
          <label><span className="field-label">Reason</span>
            <input className="field" value={reason} onChange={e => setReason(e.target.value)} required minLength={3} maxLength={300} disabled={pending}
              placeholder={open === "stop" ? "For example: waiting for the customer’s answer" : "For example: customer asked for a later date"} />
            <span className="meta mt-1 block">Only your team sees it, in the order history.</span></label>
          <p className="text-[14px] font-semibold">{open === "stop" ? "The customer sees “Timer paused”. No message is sent." : "The customer sees the new date in Your orders. No message is sent."}</p>
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : open === "stop" ? "Stop the timer" : "Save the date"}</button>
            <button type="button" className="btn btn-outline" disabled={pending} onClick={() => show(null)}>Go back</button>
          </div>
        </form>
      )}
      {canEdit && !open && (
        <div className="flex flex-wrap gap-3">
          {stopped
            ? <button type="button" className="btn btn-pink" disabled={pending} onClick={() => run(() => switchTimer(id, true), "")}><Play size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Starting…" : "Start again"}</button>
            : <>
              {!late && <button type="button" className="btn btn-outline" onClick={() => show("stop")}><Pause size={16} strokeWidth={2.4} aria-hidden /> Stop timer</button>}
              <button type="button" className="btn btn-outline" onClick={() => show("date")}><CalendarClock size={16} strokeWidth={2.4} aria-hidden /> Change date</button>
            </>}
        </div>
      )}
    </div>
  );
}
