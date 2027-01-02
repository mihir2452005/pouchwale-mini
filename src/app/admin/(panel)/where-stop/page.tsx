import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { indiaDate } from "@/lib/catalog";
import { MAIN_STEPS, STEP_LABEL, isMain, spent } from "@/lib/journey";
import { can, requireAdminPage } from "@/server/auth";
import { journeySettings } from "@/server/journey";
import { getStops, journeySince, stoppedCustomers } from "@/server/journey-admin";
import { DesignScreens } from "@/components/admin/DesignScreens";
import { DESIGN_SCREENS } from "@/lib/design-look";
import { Card, Empty, PageHeader, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Where customers stop" };

const DAY = 864e5, PERIODS = [[1, "Today"], [7, "7 days"], [30, "30 days"]] as const;
const n = (v: number) => v.toLocaleString("en-IN");
const pct = (v: number) => `${v > 0 && v < 10 ? Number(v.toFixed(1)) : Math.round(v)}%`;
/** Midnight in India at the start of a day typed as 2027-01-31; null when it is no date. */
const dayStart = (v?: string) => { const d = /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? new Date(`${v}T00:00:00+05:30`) : null; return d && !isNaN(d.getTime()) ? d : null; };

type Trend = { text: string; good: boolean | null } | null;
const tint = (good: boolean | null) => (good === null ? "bg-[#ECECE8]" : good ? "bg-blue-tint" : "bg-orange-tint");

function Kpi({ label, value, note, trend, href, big = false }: { label: string; value: string; note: string; trend: Trend; href?: string; big?: boolean }) {
  const body = (
    <>
      <span className="block text-[15px] font-bold">{label}</span>
      <span className={`mt-1 block break-words font-extrabold leading-[1.15] tabular-nums ${big ? "text-[24px]" : "text-[30px]"}`}>{value}</span>
      <span className={`mt-1 block text-[14px] font-semibold ${big ? "" : "text-fg2"}`}>{note}</span>
      {trend && <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[13px] font-bold text-ink ${tint(trend.good)}`}>{trend.text}</span>}
    </>
  );
  const box = `block min-w-0 rounded-2xl border-2 px-4 py-3.5 ${big ? "border-ink bg-[#C4161C] text-white sm:col-span-2 xl:col-span-4" : "border-ink/20 bg-white"}`;
  return href ? <Link href={href} className={`${box} outline-ink hover:outline-2`}>{body}</Link> : <div className={box}>{body}</div>;
}

export default async function WhereStop({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("dashboard.view");
  const { get } = await readParams(searchParams);
  const now = new Date(), today = dayStart(indiaDate(now))!;
  const first = dayStart(get("from")), last = dayStart(get("to"));
  const own = first || last ? { from: first ?? new Date(last!.getTime() - 29 * DAY), last: last ?? today } : null;
  const days = PERIODS.find(p => p[0] === Number(get("days")))?.[0] ?? 7;
  const from = own ? own.from : new Date(today.getTime() - (days - 1) * DAY);
  const to = own && own.last < today ? new Date(own.last.getTime() + DAY) : now;
  // the same length of time just before, up to the same hour of the day
  const length = Math.max(DAY, Math.ceil((to.getTime() - from.getTime()) / DAY) * DAY);

  const seesCustomers = can(admin, "customers.view");
  const asked = get("at"), at = seesCustomers && asked && (asked === "call" || (isMain(asked) && asked !== "order")) ? asked : null;
  const [settings, since, s, old, people] = await Promise.all([
    journeySettings(), journeySince(), getStops(from, to), getStops(new Date(from.getTime() - length), new Date(to.getTime() - length)),
    at ? stoppedCustomers(from, to, at) : null,
  ]);
  const comparable = !!since && since.getTime() <= from.getTime() - length && old.visitors > 0;
  const more = (a: number, b: number, upIsGood: boolean | null): Trend => {
    if (!comparable || !b) return null;
    const d = Math.round(((a - b) / b) * 100);
    return d ? { text: `${Math.abs(d)}% ${d > 0 ? "more" : "less"} than before`, good: upIsGood === null ? null : d > 0 === upIsGood } : { text: "Same as before", good: null };
  };
  const points = (a: number, b: number, upIsGood: boolean): Trend => {
    if (!comparable) return null;
    const good = a > b === upIsGood;
    return pct(a) === pct(b) ? { text: "Same as before", good: null } : { text: `${good ? "Better" : "Worse"}: was ${pct(b)}`, good };
  };
  const worst = s.worst, late = s.worstAfterCart;
  const period = own ? `from=${indiaDate(from)}&to=${indiaDate(own.last)}` : `days=${days}`;
  const listHref = (step: string) => (seesCustomers ? `?${period}&at=${step}#customers` : undefined);
  const title = at === "call" ? "Customers to call back" : at ? `Stopped at: ${STEP_LABEL[at]}` : "";
  const unnamed = at && at !== "call" ? (s.steps.find(x => x.step === at)?.stopped ?? 0) - (people?.length ?? 0) : 0;

  return (
    <>
      <PageHeader eyebrow="Customer journey" title="Where customers stop" intro="At which step customers do not continue. Everybody counts once, at the furthest step they reached. Somebody still on the site is not counted as stopped." />

      <div className="mb-6 flex flex-wrap items-end gap-x-5 gap-y-4">
        <div role="group" aria-label="Period" className="flex rounded-full border-2 border-ink bg-white p-1">
          {PERIODS.map(([d, label]) => (
            <Link key={d} href={`?days=${d}`} aria-current={!own && d === days ? "true" : undefined}
              className={`rounded-full px-4 py-1.5 text-[14px] font-bold ${!own && d === days ? "bg-ink text-white" : "hover:bg-yellow"}`}>{label}</Link>
          ))}
        </div>
        <form className="flex flex-wrap items-end gap-3">
          <label><span className="field-label">From</span><input type="date" name="from" defaultValue={own ? indiaDate(from) : ""} max={indiaDate(now)} className="field" /></label>
          <label><span className="field-label">To</span><input type="date" name="to" defaultValue={own ? indiaDate(own.last) : ""} max={indiaDate(now)} className="field" /></label>
          <button className="btn btn-ink">Apply</button>
        </form>
      </div>

      {!settings.on && (
        <p role="status" className="mb-6 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          Recording is switched off, so nothing new is counted. {seesCustomers ? <><Link href="/admin/customers" className="underline underline-offset-4">Open Customers</Link> to switch it on.</> : "It is switched on in Customers."}</p>
      )}

      {!s.visitors ? <Empty title="No visits in this period" body="Steps are counted from the day recording is switched on." /> : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {worst ? (
              <Kpi big label="We lose the most at" value={STEP_LABEL[worst.step]} href={s.named[worst.step] ? listHref(worst.step) : undefined} trend={points(worst.lost, old.steps.find(x => x.step === worst.step)!.lost, false)}
                note={`${n(worst.stopped)} of ${n(worst.reached)} did not continue (${pct(worst.lost)}).${late && late.step !== worst.step ? ` From the cart on: ${STEP_LABEL[late.step]}, ${n(late.stopped)}.` : ""}`} />
            ) : <Kpi label="We lose the most at" value="-" note="Nobody has stopped yet" trend={null} />}
            <Kpi label="Visitors" value={n(s.visitors)} note="People who opened the shop" trend={more(s.visitors, old.visitors, true)} />
            <Kpi label="Orders" value={pct(s.rate)} note={`${n(s.orders)} of ${n(s.visitors)} visitors ordered`} trend={points(s.rate, old.rate, true)} />
            <Kpi label="To call back" value={n(s.call)} note="Gave their number and had a cart, but no order" trend={more(s.call, old.call, false)} href={listHref("call")} />
            <Kpi label="Time on site" value={spent(s.averageMs)} note="Average per visitor" trend={more(s.averageMs, old.averageMs, null)} />
          </div>

          <Card className="mt-6">
            <h2 className="pw-h4">Step by step</h2>
            <p className="meta mt-1 flex flex-wrap gap-x-5 gap-y-1">
              <span className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-full bg-blue" />Continued</span>
              <span className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-full bg-[#C4161C]" />Stopped here</span>
              <span className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-full bg-yellow" />On the site now</span>
            </p>
            <ol className="mt-5 grid gap-3">
              {s.steps.map((x, i) => {
                const width = (v: number) => `${(v / s.visitors) * 100}%`, bad = x.step === worst?.step, end = x.step === "order", named = s.named[x.step] ?? 0, href = named ? listHref(x.step) : undefined;
                return (
                  <li key={x.step} className={`rounded-xl border-2 px-4 py-3 ${bad ? "border-[#C4161C] bg-[#FDECEC]" : "border-ink/15"}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h3 className="text-[16px] font-extrabold">{i + 1}. {STEP_LABEL[x.step]}{bad && <span className="ml-2 inline-block rounded-full bg-[#C4161C] px-2.5 py-0.5 text-[13px] font-bold text-white">Most customers lost</span>}</h3>
                      {end ? <p className="font-extrabold tabular-nums">{n(x.reached)} ordered</p> : <p className={`font-extrabold tabular-nums ${x.stopped ? "text-[#C4161C]" : ""}`}>{n(x.stopped)} stopped here ({pct(x.lost)})</p>}
                    </div>
                    <div aria-hidden className="mt-2 flex h-4 overflow-hidden rounded-full bg-[#ECECE8]">
                      <span className="h-full bg-blue" style={{ width: width(end ? x.reached : x.continued) }} />
                      <span className="h-full bg-[#C4161C]" style={{ width: width(x.stopped) }} />
                      <span className="h-full bg-yellow" style={{ width: width(x.here) }} />
                    </div>
                    <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[14px] font-semibold">
                      <span>{n(x.reached)} reached{!end && ` · ${n(x.continued)} continued`}{x.here > 0 && ` · ${n(x.here)} here now`}{!end && s.time[x.step] > 0 && ` · ${spent(s.time[x.step])} on average`}</span>
                      {href && <Link href={href} className="inline-flex items-center gap-1 font-bold underline underline-offset-4">See {n(named)} with a mobile number <ArrowRight size={15} strokeWidth={2.4} aria-hidden /></Link>}
                    </p>
                    {x.step === "design" && s.design && <DesignScreens d={s.design} />}
                  </li>
                );
              })}
            </ol>
          </Card>
        </>
      )}

      {people && at && (
        <section id="customers" className="mt-8 scroll-mt-6">
          <h2 className="pw-h4 mb-1">{title}</h2>
          <p className="meta mb-4">{people.length ? "Latest first." : "Nobody here gave a mobile number."}{people.length === 200 ? " The latest 200 are shown." : unnamed > 0 ? ` ${n(unnamed)} more did not give a mobile number.` : ""}</p>
          {people.length > 0 && (
            <Table head={["Customer", "Mobile", "Stopped at", "Last seen", "Time on site"]}>
              {people.map(p => (
                <tr key={p.mobile} className="hover:bg-yellow-tint">
                  <td>{p.id ? <Link href={`/admin/customers/${p.id}`} className="link-line font-extrabold">{p.name || "No name yet"}</Link> : "No name yet"}</td>
                  <td className="whitespace-nowrap"><a href={`tel:+91${p.mobile}`} className="link-line">{p.mobile}</a></td>
                  <td className="font-bold">{STEP_LABEL[MAIN_STEPS[p.n - 1]]}{MAIN_STEPS[p.n - 1] === "design" && p.screen ? `: ${DESIGN_SCREENS[p.screen - 1]}` : ""}</td>
                  <td className="whitespace-nowrap">{fmtDateTime(p.last)}</td>
                  <td className="whitespace-nowrap tabular-nums">{spent(p.ms)}</td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
    </>
  );
}
