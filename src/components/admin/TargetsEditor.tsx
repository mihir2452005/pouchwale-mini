"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { saveDailyTargets } from "@/app/admin/actions";
import { WORK, WORK_IDS, type Targets } from "@/lib/my-day";
import { useSave } from "./useSave";

/** The daily target of each kind of work, typed by a superadmin. An empty box means no target. */
export function TargetsEditor({ initial }: { initial: Targets }) {
  const { run, pending, Notice } = useSave();
  const [was, setWas] = useState(initial);
  const [value, setValue] = useState<Record<string, string>>(() => Object.fromEntries(WORK_IDS.map(id => [id, initial[id] ? String(initial[id]) : ""])));
  const save = () => {
    const typed = Object.fromEntries(WORK_IDS.map(id => [id, Number(value[id] || 0)])) as Targets;
    run(() => saveDailyTargets(typed, was), "", () => setWas(typed));
  };
  return (
    <details className="stamp group mt-6">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 [&::-webkit-details-marker]:hidden">
        <span><span className="pw-h4 block">Set daily targets</span><span className="meta mt-1 block">How many each team should finish in one working day.</span></span>
        <ChevronDown size={22} strokeWidth={2.6} aria-hidden className="shrink-0 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <form className="grid gap-5 border-t-2 border-ink p-5" onSubmit={e => { e.preventDefault(); save(); }}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {WORK_IDS.map(id => (
            <label key={id}><span className="field-label">{WORK[id].label}</span>
              <input type="number" inputMode="numeric" min={0} max={100000} step={1} className="field" placeholder="No target" value={value[id]} onChange={e => setValue({ ...value, [id]: e.target.value })} />
              <span className="meta mt-1 block">{WORK[id].many} a day{id === "design" ? ", for each designer" : ""}</span></label>
          ))}
        </div>
        <p className="text-[15px] font-semibold">Leave a box empty for no target. Except for designers, a target is for everyone with that work together.</p>
        <div className="flex flex-wrap items-center gap-4"><button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : "Save targets"}</button><Notice /></div>
      </form>
    </details>
  );
}
