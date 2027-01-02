/**
 * Small server-rendered SVG charts for the dashboard. One measure per chart (never two y-scales), one brand colour
 * per chart, recessive grid, rounded data-ends on the baseline, and a native tooltip on every bar.
 * Each chart sits next to its numbers in text, so nothing depends on colour or hover alone.
 */

type Point = { label: string; value: number; tip: string };

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v) ?? 10 * p;
};

/** Vertical bars over time. Bars end in a 4px rounded top and stand on the baseline; 2px gaps between bars. */
export function ColumnChart({ data, color, format, title }: { data: Point[]; color: string; format: (v: number) => string; title: string }) {
  const W = 720, H = 260, padL = 84, padB = 38, padT = 14;
  const max = niceMax(Math.max(...data.map(d => d.value), 0));
  const plotW = W - padL, plotH = H - padB - padT;
  const step = plotW / Math.max(data.length, 1);
  const barW = Math.max(2, step - 2);
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const empty = data.every(d => !d.value);
  // skip a middle tick whose label would repeat another (small whole-number counts)
  const ticks = empty ? [0] : [0, max / 2, max].filter((t, i, all) => all.findIndex(o => format(o) === format(t)) === i);
  const every = Math.ceil(data.length / 6); // at most ~6 date labels, so they stay large
  return (
    // on a phone the chart scrolls sideways instead of shrinking its labels
    <div className="relative overflow-x-auto">
    {empty && <p className="absolute inset-x-0 top-[35%] text-center text-[16px] font-bold">Nothing in this period yet.</p>}
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} className="block h-auto w-full min-w-[540px]">
      {ticks.map(t => (
        <g key={t}>
          <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--pw-ink)" strokeOpacity={t === 0 ? 1 : 0.12} strokeWidth={t === 0 ? 2 : 1} />
          <text x={padL - 8} y={y(t) + 6} textAnchor="end" fontSize="18" fontWeight="700" fill="var(--pw-ink)">{format(t)}</text>
        </g>
      ))}
      {data.map((d, i) => {
        const x = padL + i * step + 1;
        const top = y(d.value), h = padT + plotH - top;
        const r = Math.min(4, barW / 2, h);
        const path = h <= 0 ? "" : `M${x},${padT + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${padT + plotH} Z`;
        return (
          <g key={i}>
            {/* hit target taller and wider than the bar */}
            <rect x={x - 1} y={padT} width={step} height={plotH} fill="transparent"><title>{d.tip}</title></rect>
            {path && <path d={path} fill={color} pointerEvents="none" />}
            {i % every === 0 && <text x={x + barW / 2} y={H - 10} textAnchor={i === 0 ? "start" : i + every >= data.length && i > data.length - 3 ? "end" : "middle"} fontSize="18" fontWeight="700" fill="var(--pw-ink)">{d.label}</text>}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/** Horizontal bars with the label and value written out (funnel, top sizes): the bar only shows the proportion. */
export function BarList({ rows, color, format, total }: { rows: { label: string; value: number; note?: string }[]; color: string; format: (v: number) => string; total?: number }) {
  const max = total || Math.max(...rows.map(r => r.value), 1);
  return (
    <ul className="grid gap-3">
      {rows.map(r => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-4 text-[15px] font-bold">
            <span className="min-w-0 break-words">{r.label}</span>
            <span className="shrink-0 tabular-nums">{format(r.value)}{r.note && <span className="ml-2 font-semibold text-fg2">{r.note}</span>}</span>
          </div>
          <div className="mt-1.5 h-3 rounded-full border-2 border-ink bg-white" title={`${r.label}: ${format(r.value)}`}>
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color, minWidth: r.value ? 6 : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
