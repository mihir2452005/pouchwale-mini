"use client";

import { useState } from "react";
import { saveJourney } from "@/app/admin/actions";
import type { JourneySettings } from "@/lib/journey";
import { Card } from "./ui";
import { useSave } from "./useSave";

/** Admin → Customers: records the customer journey or not, and when somebody counts as inactive. */
export function JourneySwitch({ initial, canEdit }: { initial: JourneySettings; canEdit: boolean }) {
  const { run, pending, Notice } = useSave();
  const [on, setOn] = useState(initial.on), [days, setDays] = useState(String(initial.days));
  return (
    <Card className="mt-8">
      <h2 className="pw-h4">Recording the customer journey</h2>
      <p className="mt-2 max-w-[75ch] text-[15px] font-semibold">When this is on, the shop records which steps a visitor opens and how long they use them. Once they give their mobile number, it shows here under their name. Switch it on only after the new privacy policy is on the live website.</p>
      <fieldset disabled={!canEdit || pending} className="mt-4 flex flex-wrap items-end gap-4">
        <label className="flex min-h-12 cursor-pointer items-center gap-2.5 font-bold">
          <input type="checkbox" className="size-5 shrink-0 accent-pink" checked={on} onChange={e => setOn(e.target.checked)} />Record the customer journey</label>
        <label><span className="field-label">Inactive after (days)</span>
          <input className="field max-w-[140px]" type="number" min={1} max={365} value={days} onChange={e => setDays(e.target.value)} /></label>
        {canEdit && <button type="button" className="btn btn-pink" onClick={() => run(() => saveJourney({ on, days: Number(days) }))}>{pending ? "Saving…" : "Save"}</button>}
      </fieldset>
      <div className="mt-3"><Notice /></div>
    </Card>
  );
}
