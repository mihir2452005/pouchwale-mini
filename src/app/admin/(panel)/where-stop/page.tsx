import type { Metadata } from "next";
import Link from "next/link";
import { indiaDate } from "@/lib/catalog";
import { MAIN_STEPS, STEP_LABEL, isMain, spent, type MainStep } from "@/lib/journey";
import { can, requireAdminPage } from "@/server/auth";
import { journeySettings } from "@/server/journey";
import { getSlideMap, getStops, journeySince, stoppedCustomers, type Device } from "@/server/journey-admin";
import { DesignDetail } from "@/components/admin/DesignScreens";
import { DESIGN_SCREENS } from "@/lib/design-look";
import { SLIDE_BOXES, SLIDE_GROUPS, STAY_LABEL, boxFigures, type SlideBox } from "@/lib/slide-map";
import { Empty, PageHeader, Table, fmtDateTime, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Where customers stop" };

const DAY = 864e5, DEVICES = [["", "All"], ["phone", "Phone"], ["laptop", "Laptop"]] as const, PERIODS = [[1, "Today"], [7, "7 days"], [30, "30 days"]] as const;
const n = (v: number) => v.toLocaleString("en-IN");
const pct = (v: number) => `${v > 0 && v < 10 ? Number(v.toFixed(1)) : Math.round(v)}%`;
/** Midnight in India at the start of a day typed as 2027-01-31; null when it is no date. */
const dayStart = (v?: string) => { const d = /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? new Date(`${v}T00:00:00+05:30`) : null; return d && !isNaN(d.getTime()) ? d : null; };

type Trend = { text: string; good: boolean | null } | null;
const tint = (good: boolean | null) => (good === null ? "bg-[#ECECE8]" : good ? "bg-blue-tint" : "bg-orange-tint");
const TONES = [["bg-blue-tint", "Most go on"], ["bg-yellow-tint", "Some stop"], ["bg-pink-tint", "Many stop"]] as const;
const tone = (rate: number | null) => (rate === null ? "bg-white" : TONES[rate >= 75 ? 0 : rate >= 50 ? 1 : 2][0]);

function Kpi({ label, value, note, trend, href }: { label: string; value: string; note?: string; trend?: Trend; href?: string }) {
  const body = (
    <>
      <span className="block text-[15px] font-bold">{label}</span>
      <span className="mt-0.5 block text-[28px] font-extrabold leading-[1.15] tabular-nums">{value}</span>
      {note && <span className="mt-0.5 block text-[14px] font-semibold text-fg2">{note}</span>}
      {trend && <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[13px] font-bold text-ink ${tint(trend.good)}`}>{trend.text}</span>}
    </>
  );
  const box = "block min-w-0 rounded-2xl border-2 border-ink bg-white px-4 py-3";
  return href ? <Link href={href} className={`${box} hover:bg-yellow-tint`}>{body}</Link> : <div className={box}>{body}</div>;
}

const Switch = ({ label, items }: { label: string; items: { text: string; href: string; on: boolean }[] }) => (
  <div role="group" aria-label={label} className="flex rounded-full border-2 border-ink bg-white p-1">
    {items.map(x => <Link key={x.text} href={x.href} aria-current={x.on ? "true" : undefined} className={`rounded-full px-3.5 py-1.5 text-[14px] font-bold sm:px-4 ${x.on ? "bg-ink text-white" : "hover:bg-yellow"}`}>{x.text}</Link>)}
  </div>
);

const Bar = ({ share, blue = false }: { share: number; blue?: boolean }) => (
  <span aria-hidden className="block h-2.5 overflow-hidden rounded-full bg-[#ECECE8]"><span className={`block h-full rounded-full ${blue ? "bg-blue" : "bg-ink"}`} style={{ width: `${Math.min(100, share)}%` }} /></span>
);

/** Whom the list under a box holds: those who stopped at that step or screen, or left the kit form. */
const listOf = (b: SlideBox): MainStep | "kit" | number | null => ("screen" in b ? b.screen : b.step === "kit" ? "kit" : isMain(b.step) ? b.step : null);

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
  const device = (DEVICES.find(d => d[0] && d[0] === get("device"))?.[0] ?? null) as Device;

  const seesCustomers = can(admin, "customers.view");
  const [settings, since, s, old, map] = await Promise.all([
    journeySettings(), journeySince(), getStops(from, to, device), getStops(new Date(from.getTime() - length), new Date(to.getTime() - length), device), getSlideMap(from, to, device),
  ]);
  // opens with the step that loses the largest part of its visitors; a step few people saw says too little
  const worstStep = s.steps.slice(1).filter(x => x.stopped && x.reached >= 10).reduce<(typeof s.steps)[number] | null>((a, x) => (x.lost > (a?.lost ?? 0) ? x : a), null)?.step;
  const asked = SLIDE_BOXES.find(b => b.id === get("box")), box = asked ?? SLIDE_BOXES.find(b => b.id === worstStep) ?? SLIDE_BOXES[0];
  const list = !seesCustomers ? null : get("list") === "call" ? "call" as const : get("list") === "box" ? listOf(box) : null;
  const people = list !== null ? await stoppedCustomers(from, to, device, list) : null;

  const comparable = !!since && since.getTime() <= from.getTime() - length && old.visitors > 0;
  const more = (a: number, b: number, upIsGood: boolean | null): Trend => {
    if (!comparable || !b) return null;
    const d = Math.round(((a - b) / b) * 100);
    return d ? { text: `${Math.abs(d)}% ${d > 0 ? "more" : "less"} than before`, good: upIsGood === null ? null : d > 0 === upIsGood } : { text: "Same as before", good: null };
  };
  const orderTrend: Trend = !comparable ? null : pct(s.rate) === pct(old.rate) ? { text: "Same as before", good: null } : { text: `${s.rate > old.rate ? "Better" : "Worse"}: was ${pct(old.rate)}`, good: s.rate > old.rate };

  const when = own ? { from: indiaDate(from), to: indiaDate(own.last) } : { days: String(days) };
  const url = (change: Record<string, string>) => `?${new URLSearchParams(Object.entries({ ...when, device: device ?? "", box: asked?.id ?? "", ...change }).filter(([, v]) => v))}`;
  const figures = (b: SlideBox) => boxFigures(b, map.seen, map.presses);
  const open = figures(box), stopStep = "step" in box ? s.steps.find(x => x.step === box.step) : null, stopScreen = "screen" in box ? s.design?.screens[box.screen - 1] : null;
  const stopped = stopStep && box.id !== "site" ? { n: stopStep.stopped, lost: stopStep.lost } : stopScreen ? { n: stopScreen.left, lost: stopScreen.lost } : null;
  const named = box.id === "kit" ? map.kits.open : stopStep ? s.named[stopStep.step] ?? 0 : stopScreen?.left ?? 0;
  const title = list === "call" ? "Customers to call back" : list === "kit" ? "Saw the sample kit slide, but no kit and no order" : `Stopped at: ${box.title.replace(/^(Slide )?\d(\.|:) /, "")}`;

  return (
    <>
      <PageHeader eyebrow="Customer journey" title="Where customers stop" intro="Every slide of the shop: how many people saw it, how long they stayed and which button they pressed. Open a box for its details." />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Switch label="Period" items={PERIODS.map(([d, text]) => ({ text, href: `?${new URLSearchParams({ days: String(d), ...(device ? { device } : {}), ...(asked ? { box: asked.id } : {}) })}`, on: !own && d === days }))} />
        <Switch label="Device" items={DEVICES.map(([d, text]) => ({ text, href: url({ device: d }), on: (device ?? "") === d }))} />
        <details open={!!own} className="group">
          <summary className="cursor-pointer py-2 text-[15px] font-bold underline underline-offset-4">Other dates</summary>
          <form className="mt-2 flex flex-wrap items-end gap-3">
            {device && <input type="hidden" name="device" value={device} />}
            <label><span className="field-label">From</span><input type="date" name="from" defaultValue={own ? indiaDate(from) : ""} max={indiaDate(now)} className="field" /></label>
            <label><span className="field-label">To</span><input type="date" name="to" defaultValue={own ? indiaDate(own.last) : ""} max={indiaDate(now)} className="field" /></label>
            <button className="btn btn-ink">Apply</button>
          </form>
        </details>
      </div>

      {!settings.on && (
        <p role="status" className="mb-5 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3 text-[15px] font-bold">
          Recording is switched off, so nothing new is counted. {seesCustomers ? <><Link href="/admin/customers" className="underline underline-offset-4">Open Customers</Link> to switch it on.</> : "It is switched on in Customers."}</p>
      )}

      {!s.visitors ? <Empty title="No visits in this period" body="Steps are counted from the day recording is switched on." /> : (
        <>
          {(!map.pressesSince || map.pressesSince > from) && (
            <p className="mb-5 rounded-xl border-2 border-ink/20 bg-white px-4 py-3 text-[15px] font-semibold">
              {map.pressesSince ? `Button presses are counted since ${map.pressesSince.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" })}. People and times go back further.` : "No button press is recorded yet. They are counted from now on; people and times go back further."}</p>
          )}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
            <div className="min-w-0">
              <p className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px] font-bold text-fg2">
                {TONES.map(([c, text]) => <span key={text} className="flex items-center gap-2"><span aria-hidden className={`size-3.5 rounded-full border-2 border-ink ${c}`} />{text}</span>)}
              </p>
              {SLIDE_GROUPS.map(g => (
                <section key={g.title} className="mb-6">
                  <h2 className="pw-h4 mb-2.5">{g.title}</h2>
                  <ul className={`grid grid-cols-2 gap-2.5 sm:grid-cols-3 ${g.boxes.length === 5 ? "lg:grid-cols-5" : ""}`}>
                    {g.boxes.map(b => {
                      const f = figures(b), on = b.id === box.id;
                      return (
                        <li key={b.id}>
                          <Link href={`${url({ box: b.id })}#box`} aria-current={on ? "true" : undefined}
                            className={`flex h-full flex-col rounded-2xl border-2 border-ink px-3 py-2.5 outline-ink ${f.people ? tone(f.rate) : "bg-white"} ${on ? "shadow-[4px_4px_0_0_var(--pw-ink)] outline-2" : "hover:outline-2"}`}>
                            <span className="text-[15px] font-extrabold leading-tight">{b.title}</span>
                            <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-[24px] font-extrabold leading-tight tabular-nums">{n(f.people)}</span>{f.ms >= 500 && <span className="text-[13px] font-bold tabular-nums">{spent(f.ms)}</span>}</span>
                            <span className="mt-auto pt-1 text-[13px] font-semibold leading-snug">{f.label}<br /><b className="font-extrabold">{!f.people ? "Nobody yet" : f.rate === null ? "Not counted yet" : `${pct(f.rate)} did`}</b></span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
                <Kpi label="Visitors" value={n(s.visitors)} trend={more(s.visitors, old.visitors, true)} />
                <Kpi label="On the site now" value={n(s.steps.reduce((a, x) => a + x.here, 0))} />
                <Kpi label="Orders" value={n(s.orders)} note={`${pct(s.rate)} of visitors`} trend={orderTrend} />
                <Kpi label="Sample kits" value={n(map.kits.sent)} note={device ? "All devices" : undefined} />
                <Kpi label="To call back" value={n(s.call)} note="Cart, but no order" trend={more(s.call, old.call, false)} href={seesCustomers && s.call ? `${url({ list: "call" })}#customers` : undefined} />
              </div>
            </div>

            <section id="box" aria-label={box.title} className="stamp min-w-0 scroll-mt-6 !rounded-[20px] p-5">
              <h2 className="pw-h4">{box.title}</h2>
              {!asked && worstStep === box.id && <p className="mt-2"><span className="inline-block rounded-full border-2 border-ink bg-pink-tint px-3 py-0.5 text-[13px] font-extrabold">We lose the most here</span></p>}
              <dl className="mt-3 grid grid-cols-2 gap-3">
                <div><dt className="text-[14px] font-semibold text-fg2">Saw it</dt><dd className="text-[26px] font-extrabold leading-tight tabular-nums">{n(open.people)}</dd></div>
                <div><dt className="text-[14px] font-semibold text-fg2">Average time</dt><dd className="text-[22px] font-extrabold leading-[1.45] tabular-nums">{open.people ? spent(open.ms) : "-"}</dd></div>
              </dl>
              {stopped && stopped.n > 0 && <p className="mt-2 text-[15px] font-extrabold text-[#C4161C]">{n(stopped.n)} left the shop here ({pct(stopped.lost)})</p>}
              {open.people > 0 && (
                <>
                  <h3 className="mt-5 text-[15px] font-extrabold">How long they stayed</h3>
                  <ul className="mt-2 grid gap-1.5">
                    {STAY_LABEL.map((label, i) => (
                      <li key={label} className="grid grid-cols-[84px_minmax(0,1fr)_36px] items-center gap-2 text-[14px] font-semibold"><span>{label}</span><Bar blue share={(open.stay[i] / Math.max(...open.stay)) * 100} /><b className="text-right font-extrabold tabular-nums">{n(open.stay[i])}</b></li>
                    ))}
                  </ul>
                  <h3 className="mt-5 text-[15px] font-extrabold">What they did</h3>
                  <ul className="mt-2 grid gap-2.5">
                    {open.did.map(d => (
                      <li key={d.press} className="text-[14px] font-semibold"><span className="mb-1 flex justify-between gap-3"><span>{d.label}</span><b className="font-extrabold tabular-nums">{n(d.people)}{d.times > d.people && <span className="font-semibold text-fg2"> ({n(d.times)} times)</span>}</b></span><Bar share={(d.people / Math.max(open.since, open.done, d.people, 1)) * 100} /></li>
                    ))}
                    {!box.presses.includes("press" in box.goal ? box.goal.press : "kit-send") && <li className="text-[14px] font-semibold"><span className="mb-1 flex justify-between gap-3"><span>{open.label}</span><b className="font-extrabold tabular-nums">{n(open.done)}</b></span><Bar share={open.rate ?? 0} /></li>}
                  </ul>
                </>
              )}
              {s.design && box.id.startsWith("design") && <DesignDetail d={s.design} screen={"screen" in box ? box.screen : undefined} />}
              {seesCustomers && named > 0 && <Link href={`${url({ box: box.id, list: "box" })}#customers`} className="btn btn-ink mt-5">See whom to call</Link>}
            </section>
          </div>
        </>
      )}

      {people && (
        <section id="customers" className="mt-8 scroll-mt-6">
          <h2 className="pw-h4 mb-1">{title}</h2>
          <p className="meta mb-4">{people.length ? "Latest first. Only people who gave their mobile number." : "Nobody here gave a mobile number."}{people.length === 200 ? " The latest 200 are shown." : ""}</p>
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
