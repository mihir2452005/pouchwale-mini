"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendCustomerUpdate } from "@/app/admin/actions";
import { CUSTOMER_EMAILS, isCustomerEmail } from "@/lib/customer-emails";
import { useSave } from "./useSave";
import { Status, fmtDateTime } from "./ui";

type Message = { id: string; createdAt: Date | string; event: string; status: string; error: string | null; template: string; params: string[]; channel?: string; to?: string };

/**
 * On the order page: every WhatsApp update and email sent (or tried) to this customer, with its delivery status, and a way to send
 * one now (any moment, even one switched off for automatic sending).
 */
export function CustomerMessages({ orderId, messages, moments, canSend, enabled, optedIn, email, emailOn }: {
  orderId: string; messages: Message[]; moments: { key: string; label: string }[]; canSend: boolean; enabled: boolean; optedIn: boolean;
  /** the customer's address (null: none given), and whether emails are set up and on */
  email: string | null; emailOn: boolean;
}) {
  const [event, setEvent] = useState(moments[0]?.key ?? "");
  const send = useSave();
  const router = useRouter();
  const label = (k: string) => moments.find(m => m.key === k)?.label ?? (isCustomerEmail(k) ? CUSTOMER_EMAILS[k].label : k);
  const press = (channel: "whatsapp" | "email") => send.run(async () => {
    const r = await sendCustomerUpdate(orderId, event, channel);
    if (!r.ok) router.refresh(); // a failed try is listed too
    return r;
  }, "");
  return (
    <div className="grid gap-4">
      <p className="meta break-words">{email ? <>Emails go to <b className="text-ink">{email}</b>{emailOn ? "." : ", but emails are switched off (Admin → Payments, OTP & email)."}</> : "This customer gave no email address, so no emails go to them."}</p>
      {!enabled && <p className="meta">WhatsApp updates are switched off (Admin → Customer updates).</p>}
      {!optedIn && <p className="meta font-bold !text-ink">The customer did not tick the WhatsApp updates box at checkout, so no WhatsApp messages go to them.</p>}
      {messages.length ? (
        <ol className="grid gap-3">
          {messages.map(m => (
            <li key={m.id} className="flex gap-3">
              <Status value={m.status} />
              <div className="min-w-0">
                <p className="text-[14px] font-bold">{m.channel === "email" ? `${label(m.event)} · Email to ${m.to}` : m.channel === "team" ? `Team email to ${m.to}` : label(m.event)} · {fmtDateTime(m.createdAt)}</p>
                <p className="meta break-words font-mono">{m.template}{m.params.length ? `: ${m.params.join(" | ")}` : ""}</p>
                {m.error && <p className="meta break-words">{m.error}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="meta">No WhatsApp messages or emails yet.</p>}
      {canSend && (enabled || (email && emailOn)) && (
        <div className="grid gap-2 border-t-2 border-ink pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1"><span className="field-label">Send an update now</span>
              <select className="field" value={event} onChange={e => setEvent(e.target.value)}>
                {moments.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
              </select></label>
            {email && emailOn && <button type="button" className="btn btn-outline" disabled={send.pending || !event} onClick={() => press("email")}>{send.pending ? "Sending…" : "Send by email"}</button>}
            {enabled && <button type="button" className="btn btn-outline" disabled={send.pending || !event} onClick={() => press("whatsapp")}>{send.pending ? "Sending…" : "Send on WhatsApp"}</button>}
          </div>
          <send.Notice />
        </div>
      )}
    </div>
  );
}
