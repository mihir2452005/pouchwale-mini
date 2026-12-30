import type { ReactNode } from "react";
import type { Dims } from "@/lib/catalog";

/** The review step as a specification sheet: the item, a ruled table of what was chosen, and a size drawing beside it (below it on phones). */
export default function ReviewSpec({ item, name, heading, rows, children, drawing }: {
  item: string; name: string; heading: string;
  /** `aside`: a word beside the value; `note`: a line under it */
  rows: { label: string; value: ReactNode; aside?: string; note?: string }[];
  /** the amount to pay, under the table */
  children: ReactNode;
  drawing: ReactNode;
}) {
  return (
    <div>
      <p className="text-[13px] font-extrabold uppercase leading-none tracking-[0.1em] text-pink-shade sm:text-[14px]">{item}</p>
      <p className="mt-1 text-[clamp(18px,calc(2.8*var(--svh)),24px)] font-extrabold leading-[1.15]">{name}</p>
      <div className="mt-[min(10px,calc(1*var(--svh)))] grid items-start gap-5 sm:grid-cols-[minmax(0,1fr)_170px] lg:gap-4 lg:grid-cols-[minmax(0,1fr)_140px] xl:grid-cols-[minmax(0,1fr)_170px]">
        <div className="min-w-0">
          <p className="px-2 pb-1.5 text-[12px] font-extrabold uppercase tracking-[0.03em] text-fg2 sm:text-[13px]">{heading}</p>
          <dl className="border-t-[3px] border-ink">
            {rows.map(({ label, value, aside, note }) => (
              <div key={label} className="grid grid-cols-[104px_minmax(0,1fr)] items-baseline gap-2 border-b border-ink/60 px-2 py-[clamp(2px,calc(calc(1.7*var(--svh))-10.5px),9px)] sm:grid-cols-[124px_minmax(0,1fr)]">
                <dt className="text-[13px] font-medium leading-[1.35] sm:text-[15px]">{label}</dt>
                <dd className="min-w-0 break-words leading-[1.35]">
                  <span className="text-[14px] font-extrabold tabular-nums sm:text-[15px]">{value}</span>{aside && <span className="text-[13px] font-semibold text-fg2"> {aside}</span>}
                  {note && <span className="block text-[12px] font-semibold text-fg2 sm:text-[13px]">{note}</span>}
                </dd>
              </div>
            ))}
            {children}
          </dl>
        </div>
        {drawing}
      </div>
    </div>
  );
}

/** A flat drawing of the pouch in its real proportions, with the height and width marked; the dashed lines are the top seal, the zipper and the gusset fold. */
export function SizeDrawing({ dims, zipper, mm, gusset, shown, note, label }: {
  dims: Dims; zipper: boolean; mm: string;
  /** the gusset, e.g. "Gusset 45 mm" */
  gusset: string;
  shown: string; note: string;
  /** the drawing in words, for screen readers */
  label: string;
}) {
  const k = Math.min(200 / dims.h, 130 / dims.w); // fits the frame, whatever sizes are set in Admin
  const w = dims.w * k, h = dims.h * k, x = 34 + (130 - w) / 2, y = 6 + (200 - h) / 2, r = x + w, b = y + h;
  const fold = b - Math.max(14, Math.min((dims.g / 2) * k, h * 0.3)), ax = x - 14, ay = b + 14;
  const text = "fill-fg2 text-[11px] font-extrabold tabular-nums";
  return (
    <figure className="mx-auto w-full max-w-[210px] text-center">
      <svg viewBox="0 0 176 240" role="img" aria-label={label} className="block w-full" fill="none" stroke="var(--pw-ink)" strokeLinecap="round" strokeLinejoin="round">
        <rect x={x} y={y} width={w} height={h} rx="6" fill="var(--pw-yellow-tint)" strokeWidth="2.6" />
        <g strokeWidth="1" strokeDasharray="3.5 2.5" opacity=".65">
          <path d={`M${x} ${y + 14}H${r}`} />
          <path d={`M${x} ${b - 5}Q${x + w / 2} ${fold - (b - fold)} ${r} ${b - 5}`} />
        </g>
        {zipper && <path d={`M${x} ${y + 25}H${r}M${x} ${y + 29}H${r}`} strokeWidth="1.4" />}
        <path strokeWidth="1.4" d={`M${ax} ${y}V${b}m-5 -6l5 6l5 -6M${ax - 5} ${y + 6}l5 -6l5 6M${x} ${ay}H${r}m-6 -5l6 5l-6 5M${x + 6} ${ay - 5}l-6 5l6 5`} />
        <g stroke="none" textAnchor="middle">
          <text className={text} transform={`translate(${ax - 9} ${(y + b) / 2}) rotate(-90)`}>{dims.h} {mm}</text>
          <text className={text} x={x + w / 2} y={ay + 16}>{dims.w} {mm}</text>
          <text className={text} x={x + w / 2} y={b - 8} fontSize="9">{gusset}</text>
        </g>
      </svg>
      <figcaption className="mt-1 text-[12px] leading-[1.45]">
        <span className="block font-extrabold">{shown}</span>
        <span className="block font-medium text-fg2">{note}</span>
      </figcaption>
    </figure>
  );
}
