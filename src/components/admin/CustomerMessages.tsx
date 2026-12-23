"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendCustomerUpdate } from "@/app/admin/actions";
import { useSave } from "./useSave";
import { Status, fmtDateTime } from "./ui";

type Message = { id: string; createdAt: Date | string; event: string; status: string; error: string | null; template: string; params: string[]; channel?: string; to?: string };

/**
 * On the order page: every WhatsApp update sent (or tried) to this customer, and every alert to the team about the order, with its delivery status, and a way to send
 * one now (any moment, even one switched off for automatic sending).
 */
export function CustomerMessages({ orderId, messages, moments, canSend, enabled, optedIn }: {
  orderId: string; messages: Message[]; moments: { key: string; label: string }[]; canSend: boolean; enabled: boolean; optedIn: boolean;
}) {
  const [event, setEvent] = useState(moments[0]?.key ?? "");
  const send = useSave();
  const router = useRouter();
  const label = (k: string) => moments.find(m => m.key === k)?.label ?? k;
  return (
    <div className="grid gap-4">
      {!enabled && <p className="meta">WhatsApp updates are switched off (Admin → Customer updates).</p>}
      {!optedIn && <p className="meta font-bold !text-ink">The customer unticked the WhatsApp updates box at checkout, so no WhatsApp messages go to them.</p>}
      {messages.length ? (
        <ol className="grid gap-3">
          {messages.map(m => (
            <li key={m.id} className="flex gap-3">
              <Status value={m.status} />
              <div className="min-w-0">
                <p className="text-[14px] font-bold">{m.channel === "email" ? `Email to ${m.to}` : m.channel === "team" ? `Team alert to ${m.to}` : label(m.event)} · {fmtDateTime(m.createdAt)}</p>
                <p className="meta break-words font-mono">{m.template}{m.params.length ? `: ${m.params.join(" | ")}` : ""}</p>
                {m.error && <p className="meta break-words">{m.error}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="meta">No WhatsApp messages or emails yet.</p>}
      {canSend && enabled && (
        <div className="grid gap-2 border-t-2 border-ink pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1"><span className="field-label">Send an update now</span>
              <select className="field" value={event} onChange={e => setEvent(e.target.value)}>
                {moments.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select></label>
            <button type="button" className="btn btn-outline" disabled={send.pending || !event}
              onClick={() => send.run(async () => {
                const r = await sendCustomerUpdate(orderId, event);
                if (!r.ok) router.refresh(); // a failed try is listed too
                return r;
              }, "")}>{send.pending ? "Sending…" : "Send on WhatsApp"}</button>
          </div>
          <send.Notice />
        </div>
      )}
    </div>
  );
}
