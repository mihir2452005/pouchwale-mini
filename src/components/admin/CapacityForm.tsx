"use client";

import { useState } from "react";
import { saveMachineCapacity } from "@/app/admin/actions";
import { fullQuantities } from "@/lib/capacity";
import { useSave } from "./useSave";

const n = (v: number) => v.toLocaleString("en-IN");

/** How many pouches the machines make in a day, and what that closes in the shop right now. Saved on its own, at once. */
export function CapacityForm({ perDay, ordered, quantities, canEdit }: { perDay: number | null; ordered: number; quantities: number[]; canEdit: boolean }) {
  const { run, pending, Notice } = useSave();
  const [value, setValue] = useState(perDay ? String(perDay) : "");
  const full = fullQuantities(quantities, perDay, ordered), never = fullQuantities(quantities, perDay, 0);
  const facts = [
    ["Ordered today", n(ordered)],
    ["Left today", perDay ? n(Math.max(0, perDay - ordered)) : "No limit"],
    ["Closed in the shop now", full.length ? full.map(n).join(", ") : "None"],
  ];
  return (
    <section aria-labelledby="capacity" className="stamp mb-6 p-5 md:p-6">
      <h2 id="capacity" className="pw-h4">Machine capacity</h2>
      <p className="meta mt-1">A quantity closes in the shop when it is bigger than what is left for today. Quantities that still fit stay open, in as many variants as the customer wants. The smallest quantity ({n(Math.min(...quantities))} pouches) never closes. Everything opens again at midnight.</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="rounded-xl border-2 border-ink px-4 py-3"><dt className="text-[15px] font-bold">{k}</dt><dd className="mt-0.5 text-[22px] font-extrabold tabular-nums">{v}</dd></div>
        ))}
      </dl>
      {never.length > 0 && <p role="status" className="mt-4 text-[15px] font-bold">{never.map(n).join(" and ")} pouches is more than one day’s capacity, so it stays closed every day.</p>}
      {canEdit ? (
        <form className="mt-5 flex flex-wrap items-end gap-4" onSubmit={e => { e.preventDefault(); run(() => saveMachineCapacity(value.trim() === "" ? null : Number(value)), "Saved. The shop follows within a minute."); }}>
          <label><span className="field-label">Pouches the machines make in a day</span>
            <input className="field tabular-nums" type="number" inputMode="numeric" min={1} max={100000000} step={1} placeholder="No limit" value={value} onChange={e => setValue(e.target.value)} /></label>
          <button className="btn btn-pink" disabled={pending}>{pending ? "Saving…" : "Save capacity"}</button><Notice />
          <p className="meta basis-full">Empty = no limit. This works on the live website at once, without “Save and make live”.</p>
        </form>
      ) : <p className="mt-4 text-[15px] font-semibold">Only someone who may change the live website can set this.</p>}
    </section>
  );
}
