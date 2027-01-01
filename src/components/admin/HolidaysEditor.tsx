"use client";

import { useState } from "react";
import { CalendarPlus, Trash2 } from "lucide-react";
import { saveHolidays } from "@/app/admin/actions";
import { WEEK, WEEKDAYS, weekdaysText } from "@/lib/holidays";
import type { OrderMove } from "@/server/order-timer";
import { Card } from "./ui";
import { useSave } from "./useSave";

type Day = { date: string; name: string; text: string };
type Change = { add: { from: string; to?: string; name: string }[]; remove: string[]; workdays?: number[] };

/** Admin → Holidays: the working days of the week, and the holidays. When a change moves orders that are being made, they are listed first and nothing is saved yet. */
export function HolidaysEditor({ workdays, coming, over, suggested, today }: { workdays: number[]; coming: Day[]; over: Day[]; suggested: Day[]; today: string }) {
  const { run, pending, Notice, clear } = useSave();
  const [form, setForm] = useState({ from: "", to: "", name: "" });
  const [picked, setPicked] = useState<string[]>([]);
  const [week, setWeek] = useState(workdays);
  const [ask, setAsk] = useState<{ change: Change; moves: OrderMove[] } | null>(null);

  const save = (change: Change, sure = false) => run(() => saveHolidays({ ...change, sure }), "", r => {
    if (!r.saved) { clear(); setAsk({ change, moves: r.moves }); return; }
    setAsk(null);
    if (change.add.length) { setForm({ from: "", to: "", name: "" }); setPicked([]); }
  });
  const off = pending || !!ask, changed = WEEK.some(d => week.includes(d) !== workdays.includes(d));

  return (
    <div className="grid gap-6">
      {ask ? (
        <section role="alertdialog" aria-labelledby="moves-title" className="stamp grid gap-4 !bg-yellow-tint p-5 md:p-6">
          <h2 id="moves-title" className="pw-h4">{ask.moves.length === 1 ? "The dispatch date of 1 order will move" : `The dispatch dates of ${ask.moves.length} orders will move`}</h2>
          <ul className="grid gap-1.5 text-[15px] font-semibold">{ask.moves.map(m => <li key={m.code}><strong>{m.code}</strong>: {m.from} to {m.to}</li>)}</ul>
          <p className="text-[15px] font-semibold">These customers see the new date in Your orders. No message is sent to them.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-pink" disabled={pending} onClick={() => save(ask.change, true)}>{pending ? "Saving…" : "Yes, save and move"}</button>
            <button type="button" className="btn btn-outline" disabled={pending} onClick={() => setAsk(null)}>Go back</button>
          </div>
        </section>
      ) : <Notice />}

      <Card>
        <h2 className="pw-h4">Working days</h2>
        <p className="mt-2 text-[15px] font-semibold">Tick the days your factory works. Customers see them in Your orders, as “{weekdaysText(workdays)}”.</p>
        <fieldset className="mt-4 flex flex-wrap gap-2.5" disabled={off}>
          <legend className="sr-only">Working days</legend>
          {WEEK.map(d => (
            <label key={d} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border-2 border-ink px-3.5 py-2.5 font-bold ${week.includes(d) ? "bg-blue-tint" : "bg-white"}`}>
              <input type="checkbox" className="size-5 shrink-0 accent-pink" checked={week.includes(d)}
                onChange={e => setWeek(e.target.checked ? [...week, d] : week.filter(x => x !== d))} />{WEEKDAYS[d]}</label>
          ))}
        </fieldset>
        {!week.length && <p role="alert" className="mt-3 text-[15px] font-bold">Tick at least one day.</p>}
        <button type="button" className="btn btn-pink mt-4" disabled={off || !changed || !week.length} onClick={() => save({ add: [], remove: [], workdays: week })}>Save working days</button>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="pw-h4">Coming holidays</h2>
          {coming.length === 0 ? <p className="mt-3 text-[15px] font-semibold">None yet. Add one, or pick from the list of festivals.</p> : (
            <ul className="mt-4 grid gap-2">
              {coming.map(h => (
                <li key={h.date} className="flex items-center justify-between gap-3 rounded-xl border-2 border-ink px-4 py-2.5">
                  <span className="min-w-0"><span className="block font-extrabold">{h.name}</span><span className="meta block">{h.text}</span></span>
                  <button type="button" className="btn btn-outline shrink-0 !px-3 !py-1.5 text-[13px]" disabled={off} aria-label={`Remove ${h.name}, ${h.text}`}
                    onClick={() => save({ add: [], remove: [h.date] })}><Trash2 size={15} strokeWidth={2.4} aria-hidden /> Remove</button>
                </li>
              ))}
            </ul>
          )}
          {over.length > 0 && (
            <details className="mt-5"><summary className="cursor-pointer font-bold">Over ({over.length})</summary>
              <ul className="mt-2 grid gap-1 text-[14px] font-semibold">{over.map(h => <li key={h.date}>{h.text}: {h.name}</li>)}</ul></details>
          )}
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <h2 className="pw-h4">Add a holiday</h2>
            <form className="mt-4 grid gap-4" onSubmit={e => { e.preventDefault(); save({ add: [form], remove: [] }); }}>
              <label><span className="field-label">Holiday or event</span>
                <input className="field" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={80} placeholder="For example: Diwali break" disabled={off} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label><span className="field-label">Date</span>
                  <input type="date" className="field" value={form.from} min={today} onChange={e => setForm({ ...form, from: e.target.value })} required disabled={off} /></label>
                <label><span className="field-label">Last day (if longer)</span>
                  <input type="date" className="field" value={form.to} min={form.from || today} onChange={e => setForm({ ...form, to: e.target.value })} disabled={off} /></label>
              </div>
              <button className="btn btn-pink justify-self-start" disabled={off}><CalendarPlus size={16} strokeWidth={2.4} aria-hidden /> Add holiday</button>
            </form>
          </Card>

          {suggested.length > 0 && (
            <Card>
              <h2 className="pw-h4">Festivals to pick from</h2>
              <p className="mt-2 text-[15px] font-semibold">Gujarat holidays of 2027. Tick only the days your factory is closed. Eid and Muharram can shift by a day.</p>
              <div className="mt-4 grid gap-x-5 sm:grid-cols-2">
                {suggested.map(h => (
                  <label key={h.date} className="flex cursor-pointer items-start gap-3 py-2">
                    <input type="checkbox" className="mt-1 size-5 shrink-0 accent-pink" checked={picked.includes(h.date)} disabled={off}
                      onChange={e => setPicked(e.target.checked ? [...picked, h.date] : picked.filter(d => d !== h.date))} />
                    <span className="min-w-0"><span className="block font-bold">{h.name}</span><span className="meta block">{h.text}</span></span>
                  </label>
                ))}
              </div>
              <button type="button" className="btn btn-pink mt-4" disabled={off || !picked.length}
                onClick={() => save({ add: suggested.filter(h => picked.includes(h.date)).map(h => ({ from: h.date, name: h.name })), remove: [] })}>
                <CalendarPlus size={16} strokeWidth={2.4} aria-hidden /> Add {picked.length || ""} ticked</button>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
