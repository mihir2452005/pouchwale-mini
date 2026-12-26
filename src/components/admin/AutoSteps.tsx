"use client";

import { Check, Pause, Play } from "lucide-react";
import { holdOrder } from "@/app/admin/actions";
import { useSave } from "./useSave";

/** Admin → an order: when it moves on by itself, and Hold / Continue. */
export function AutoSteps({ id, steps, held, canEdit }: {
  id: string; canEdit: boolean;
  steps: { label: string; when: string; done: boolean }[];
  /** since when the order is on hold, or null */
  held: string | null;
}) {
  const { run, pending, Notice } = useSave();
  return (
    <div className="grid gap-4">
      <ul className="grid gap-2">
        {steps.map(s => (
          <li key={s.label} className={`flex items-center justify-between gap-3 rounded-xl border-2 border-ink px-3 py-2 text-[15px] ${s.done ? "bg-blue-tint" : "bg-white"}`}>
            <span className="flex items-center gap-2 font-extrabold">{s.done && <Check size={16} strokeWidth={3} aria-label="Done" />}{s.label}</span>
            <span className="text-right font-semibold">{s.done ? "Done" : held ? "On hold" : s.when}</span>
          </li>
        ))}
      </ul>
      {held && <p className="rounded-xl border-2 border-ink bg-yellow px-3 py-2 text-[14px] font-bold">On hold since {held}. Nothing moves until you press Continue. The promised date stays the same.</p>}
      <Notice />
      {canEdit && steps.some(s => !s.done) && (held
        ? <button type="button" className="btn btn-pink justify-self-start" disabled={pending} onClick={() => run(() => holdOrder(id, false), "")}><Play size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Saving…" : "Continue"}</button>
        : <button type="button" className="btn btn-outline justify-self-start" disabled={pending} onClick={() => run(() => holdOrder(id, true), "On hold.")}><Pause size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Saving…" : "Hold this order"}</button>)}
      {!held && <p className="meta">The order moves by itself and the customer sees it. Not ready in time? Press Hold before the step.</p>}
    </div>
  );
}
