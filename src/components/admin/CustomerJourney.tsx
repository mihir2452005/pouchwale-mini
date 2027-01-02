import type { ReactNode } from "react";
import { Check, Clock, MapPin, Minus } from "lucide-react";
import type { Journey } from "@/server/journey-admin";
import { SEEN_LABEL, STEP_LABEL, spent, type Seen, type Step } from "@/lib/journey";
import { CustomerDesigns } from "./DesignScreens";
import { Card, fmtDateTime, statusLabel } from "./ui";

const SEEN_TONE: Record<Seen, string> = { now: "bg-blue-tint", left: "bg-yellow", inactive: "bg-orange-tint" };
const WHO = { customer: ["Waiting for the customer", "bg-yellow"], us: ["Waiting for us", "bg-pink-tint"], courier: ["With the courier", "bg-blue-tint"], nobody: ["Finished", "bg-white"] } as const;
const DEVICE: Record<string, string> = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" };
const FIRST = 5;
const name = (s: string) => STEP_LABEL[s as Step] ?? s;

const Pill = ({ tone, children }: { tone: string; children: ReactNode }) =>
  <span className={`inline-block shrink-0 whitespace-nowrap rounded-full border-2 border-ink px-2.5 py-0.5 text-[13px] font-extrabold ${tone}`}>{children}</span>;
export const SeenPill = ({ seen }: { seen: Seen }) => <Pill tone={SEEN_TONE[seen]}>{SEEN_LABEL[seen]}</Pill>;

/** Admin → Customers → a customer: how far they came, where they stopped, the time they took, and every visit. */
export function CustomerJourney({ j }: { j: Journey }) {
  const visit = (v: Journey["visits"][number]) => (
    <li key={`${v.at.getTime()}-${v.device}`} className="rounded-xl border-2 border-ink p-3">
      <p className="flex flex-wrap justify-between gap-2 font-extrabold"><span>{fmtDateTime(v.at)}</span><span className="tabular-nums">{spent(v.ms)}</span></p>
      <p className="meta">{DEVICE[v.device ?? ""] ?? "Unknown device"}, last seen {fmtDateTime(v.lastAt)}</p>
      <ul className="mt-2 grid gap-1 text-[15px] font-semibold">
        {v.steps.map(s => <li key={s.step} className="flex justify-between gap-3"><span>{name(s.step)}</span><span className="shrink-0 tabular-nums">{s.ms >= 500 ? spent(s.ms) : ""}</span></li>)}
      </ul>
    </li>
  );
  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pw-h4">Journey on the site</h2>
        <SeenPill seen={j.seen} />
      </div>
      {j.visits.length ? (
        <>
          <p className="mt-2 text-[16px] font-semibold">
            {j.at === "order" ? "Placed an order" : j.at ? <>{j.seen === "now" ? "Now at" : "Stopped at"}: <strong className="font-extrabold">{name(j.at)}</strong></> : "No step of an order yet"}
            {" · "}{spent(j.ms)} on the site in {j.visits.length} {j.visits.length === 1 ? "visit" : "visits"} · last seen {fmtDateTime(j.last)}
          </p>
          <ol className="mt-4 grid gap-2">
            {j.steps.map(s => (
              <li key={s.step} className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl border-2 px-3 py-2 ${s.state === "here" ? "border-ink bg-yellow" : s.state === "done" ? "border-ink bg-white" : "border-ink/20 bg-white text-fg2"}`}>
                {s.state === "done" ? <Check size={18} strokeWidth={3} aria-label="Done" /> : s.state === "here" ? <MapPin size={18} strokeWidth={2.6} aria-hidden /> : <Minus size={18} strokeWidth={2.6} aria-label="Not reached" />}
                <span className="font-extrabold">{name(s.step)}{s.state === "here" && <span className="font-semibold"> ({j.seen === "now" ? "here now" : "stopped here"})</span>}
                  {s.firstAt && <span className="meta block !text-inherit">{fmtDateTime(s.firstAt)}</span>}</span>
                <span className="text-right font-extrabold tabular-nums">{s.ms >= 500 ? spent(s.ms) : ""}</span>
              </li>
            ))}
          </ol>
        </>
      ) : <p className="meta mt-3">{j.settings.on ? "No visit recorded with this mobile number yet." : "Recording is switched off. Switch it on in Admin → Customers."}</p>}

      <CustomerDesigns looks={j.looks} />

      {j.after.length > 0 && (
        <>
          <h3 className="mt-7 text-[17px] font-extrabold">After the order</h3>
          <ul className="mt-3 grid gap-3">
            {j.after.map(o => (
              <li key={o.code} className="rounded-xl border-2 border-ink p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-extrabold">{o.code}</span><Pill tone={WHO[o.who][1]}>{WHO[o.who][0]}</Pill></div>
                <p className="mt-1 text-[15px] font-semibold">{o.what}</p>
                <ul className="mt-2 grid gap-1 text-[15px]">
                  {o.events.map(e => <li key={e.status} className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold first-letter:uppercase">{statusLabel(e.status)}</span><span className="tabular-nums">{fmtDateTime(e.at)}</span></li>)}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}

      {j.visits.length > 0 && (
        <>
          <h3 className="mt-7 flex items-center gap-2 text-[17px] font-extrabold"><Clock size={18} strokeWidth={2.4} aria-hidden /> Every visit</h3>
          <ul className="mt-3 grid gap-3 lg:grid-cols-2">{j.visits.slice(0, FIRST + 1).map(visit)}</ul>
          {j.visits.length > FIRST + 1 && (
            <details className="mt-3">
              <summary className="cursor-pointer py-2 text-[15px] font-extrabold underline underline-offset-4">Show {j.visits.length - FIRST - 1} older</summary>
              <ul className="mt-2 grid gap-3 lg:grid-cols-2">{j.visits.slice(FIRST + 1).map(visit)}</ul>
            </details>
          )}
        </>
      )}
    </Card>
  );
}
