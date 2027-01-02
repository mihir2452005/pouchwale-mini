import type { ReactNode } from "react";
import type { Journey, Stops } from "@/server/journey-admin";
import { FINISHES, PRODUCTS, SIZES, inr } from "@/lib/catalog";
import { DESIGN_SCREENS, PROBLEM_LABEL, wentBack, type DesignChoice } from "@/lib/design-look";
import { spent } from "@/lib/journey";
import { fmtDateTime } from "./ui";

const n = (v: number) => v.toLocaleString("en-IN");
const named = (list: readonly { id: string; name: string }[], id: string) => list.find(x => x.id === id)?.name ?? id;
const size = (id: string) => named(SIZES, id), finish = (id: string) => named(FINISHES, id), zipper = (id: string) => (id === PRODUCTS[0].id ? "No zipper" : "With zipper");
const screen = (i: number) => DESIGN_SCREENS[i - 1];

/** Where customers stop → Designing the pouch: its five screens, what was chosen by those who left, and what went wrong. */
export function DesignScreens({ d }: { d: NonNullable<Stops["design"]> }) {
  const line = (label: string, list: { value: string; people: number }[], name: (v: string) => string): [string, ReactNode] =>
    [label, list.slice(0, 3).map(x => `${name(x.value)} (${n(x.people)})`).join(", ")];
  const c = d.choices, chosen = [
    line("Size", c.size, size), line("Finish", c.finish, finish), line("Zipper", c.product, zipper), line("Quantity", c.qty, v => `${n(Number(v))} pouches`),
    ["Price on screen", c.price === null ? "No price" : `${inr(Math.round(c.price / 100) * 100)} on average`] as [string, ReactNode],
  ];
  return (
    <details open className="mt-3 border-t-2 border-ink/15 pt-3">
      <summary className="cursor-pointer py-1 text-[15px] font-extrabold underline underline-offset-4">On which screen of the designer</summary>
      <ol className="mt-3 grid gap-2">
        {d.screens.map((s, i) => {
          const bad = s.name === d.worst?.name;
          return (
            <li key={s.name} className={`rounded-xl border-2 px-3 py-2.5 ${bad ? "border-[#C4161C] bg-[#FDECEC]" : "border-ink/15 bg-white"}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="text-[15px] font-extrabold">{i + 1}. {s.name}{bad && <span className="ml-2 inline-block rounded-full bg-[#C4161C] px-2.5 py-0.5 text-[13px] font-bold text-white">Most leave here</span>}</h4>
                <p className={`text-[15px] font-extrabold tabular-nums ${s.left ? "text-[#C4161C]" : ""}`}>{n(s.left)} left here ({Math.round(s.lost)}%)</p>
              </div>
              <div aria-hidden className="mt-2 flex h-3 overflow-hidden rounded-full bg-[#ECECE8]">
                <span className="h-full bg-blue" style={{ width: `${((s.opened - s.left - s.here) / d.people) * 100}%` }} />
                <span className="h-full bg-[#C4161C]" style={{ width: `${(s.left / d.people) * 100}%` }} />
                <span className="h-full bg-yellow" style={{ width: `${(s.here / d.people) * 100}%` }} />
              </div>
              <p className="mt-1.5 text-[14px] font-semibold">
                {n(s.opened)} opened{s.here > 0 && ` · ${n(s.here)} here now`}{s.ms >= 500 && ` · ${spent(s.ms)} on average`}
                {s.paused > 0 && ` · ${n(s.paused)} paused, ${n(s.cameBack)} came back`}{s.back > 0 && ` · ${n(s.back)} went back a screen`}
              </p>
            </li>
          );
        })}
      </ol>
      <p className="meta mt-2">A pause is more than a minute without a touch.</p>
      {d.left > 0 && (
        <>
          <h4 className="mt-4 text-[15px] font-extrabold">What the {n(d.left)} who left had chosen</h4>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-[14px] font-semibold sm:grid-cols-[auto_minmax(0,1fr)]">
            {chosen.map(([k, v]) => <div key={k} className="contents"><dt className="text-fg2">{k}</dt><dd className="max-sm:mb-1">{v}</dd></div>)}
          </dl>
        </>
      )}
      <h4 className="mt-4 text-[15px] font-extrabold">Problems they met</h4>
      {d.problems.length ? (
        <ul className="mt-2 grid gap-1 text-[14px] font-semibold">{d.problems.map(p => <li key={p.problem}>{PROBLEM_LABEL[p.problem]}: {n(p.people)} {p.people === 1 ? "customer" : "customers"}, {n(p.left)} left</li>)}</ul>
      ) : <p className="meta mt-1">None.</p>}
    </details>
  );
}

const choice = (c: DesignChoice) => [
  size(c.size), finish(c.finish), zipper(c.product), `${n(c.qty)} pouches${c.variants > 1 ? ` × ${c.variants} designs` : ""}`, c.total === null ? "no price on screen" : `${inr(c.total)} on screen`,
].join(" · ");

/** A customer's page: every pouch they designed, screen by screen. */
export function CustomerDesigns({ looks }: { looks: Journey["looks"] }) {
  if (!looks.length) return null;
  return (
    <>
      <h3 className="mt-7 text-[17px] font-extrabold">In the pouch designer</h3>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {looks.map(l => {
          const at = screen(l.screen), now = l.now, back = wentBack(l.data.path);
          return (
            <li key={l.id} className="rounded-xl border-2 border-ink p-3">
              <p className="flex flex-wrap justify-between gap-2 font-extrabold"><span>{l.added ? "Added to the cart" : now ? `At ${at} now` : `Left at ${at}`}</span><span className="tabular-nums">{spent(l.data.ms.reduce((a, b) => a + b, 0))}</span></p>
              <p className="meta">{fmtDateTime(l.firstAt)}</p>
              <p className="mt-2 text-[15px] font-semibold">{choice(l.data.choice)}</p>
              <ul className="mt-2 grid gap-1 text-[15px] font-semibold">
                {DESIGN_SCREENS.map((s, i) => l.data.path.includes(i + 1) && <li key={s} className="flex justify-between gap-3"><span>{s}</span><span className="shrink-0 tabular-nums">{l.data.ms[i] >= 500 ? spent(l.data.ms[i]) : ""}</span></li>)}
              </ul>
              {(back > 0 || l.data.pauses.length > 0 || l.data.problems.length > 0) && (
                <ul className="mt-2 grid gap-1 border-t-2 border-ink/15 pt-2 text-[14px] font-semibold">
                  {back > 0 && <li>Went back: {l.data.path.map(screen).join(" → ")}</li>}
                  {l.data.pauses.map((p, i) => <li key={i}>{p.back ? `Paused ${spent(p.ms)} at ${screen(p.screen)}, then came back` : `Paused at ${screen(p.screen)} and did not come back`}</li>)}
                  {l.data.problems.map(p => <li key={p} className="text-[#C4161C]">{PROBLEM_LABEL[p]}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
