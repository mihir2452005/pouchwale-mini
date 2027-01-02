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

/** Where customers stop, a box of the designer: who left there, what those who left had chosen, and what went wrong. */
export function DesignDetail({ d, screen: at }: { d: NonNullable<Stops["design"]>; screen?: number }) {
  const line = (label: string, list: { value: string; people: number }[], name: (v: string) => string): [string, ReactNode] =>
    [label, list.slice(0, 3).map(x => `${name(x.value)} (${n(x.people)})`).join(", ")];
  const c = d.choices, chosen = [
    line("Size", c.size, size), line("Finish", c.finish, finish), line("Zipper", c.product, zipper), line("Quantity", c.qty, v => `${n(Number(v))} pouches`),
    ["Price on screen", c.price === null ? "No price" : `${inr(Math.round(c.price / 100) * 100)} on average`] as [string, ReactNode],
  ];
  const s = at ? d.screens[at - 1] : null;
  if (s) return (s.paused > 0 || s.back > 0) && (
    <ul className="mt-4 grid gap-1 text-[14px] font-semibold">
      {s.paused > 0 && <li>{n(s.paused)} paused for more than a minute, {n(s.cameBack)} came back</li>}
      {s.back > 0 && <li>{n(s.back)} went back a screen</li>}
    </ul>
  );
  return (
    <>
      {d.left > 0 && (
        <>
          <h3 className="mt-5 text-[15px] font-extrabold">What the {n(d.left)} who left had chosen</h3>
          <dl className="mt-2 grid gap-y-1 text-[14px] font-semibold">
            {chosen.map(([k, v]) => <div key={k}><dt className="inline text-fg2">{k}: </dt><dd className="inline">{v}</dd></div>)}
          </dl>
        </>
      )}
      {d.problems.length > 0 && (
        <>
          <h3 className="mt-5 text-[15px] font-extrabold">Problems they met</h3>
          <ul className="mt-2 grid gap-1 text-[14px] font-semibold">{d.problems.map(p => <li key={p.problem}>{PROBLEM_LABEL[p.problem]}: {n(p.people)} {p.people === 1 ? "customer" : "customers"}, {n(p.left)} left</li>)}</ul>
        </>
      )}
    </>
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
