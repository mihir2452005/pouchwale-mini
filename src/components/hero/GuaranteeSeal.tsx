"use client";

import { useContent, useFill, useRules } from "@/content/SiteProvider";

/**
 * The guarantee sticker: a pink starburst seal with a yellow ribbon —
 * "Dispatch in 9 days, or 100% refund. Guaranteed." Drawn in code so it stays sharp at any size.
 * The 8° tilt is drawn inside the picture, not applied to the element: the seal sits over the 3D canvas,
 * and a CSS-rotated layer there is turned as a bitmap and looks soft.
 * The burst turns slowly (stopped when motion is reduced); the words stay still.
 * The words come from Admin → Website content → Slide 1.
 */
const C = { x: 300, y: 260 };
const POINTS = 40, OUTER = 232, INNER = 212;

const burst = Array.from({ length: POINTS * 2 }, (_, i) => {
  const r = i % 2 ? INNER : OUTER, a = (i / (POINTS * 2)) * Math.PI * 2 - Math.PI / 2;
  return `${(C.x + r * Math.cos(a)).toFixed(1)},${(C.y + r * Math.sin(a)).toFixed(1)}`;
}).join(" ");

const star = (cx: number, cy: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const rr = i % 2 ? r * 0.45 : r, a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    return `${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }).join(" ");

const DISPLAY = { fontFamily: "var(--font-display)", fontWeight: 900 } as const;

export default function GuaranteeSeal({ className = "" }: { className?: string }) {
  const { hero } = useContent();
  const fill = useFill();
  const { dispatchDays: days } = useRules();
  return (
    <svg viewBox="0 10 600 500" role="img" className={className} overflow="visible"
      shapeRendering="geometricPrecision" textRendering="geometricPrecision"
      aria-label={fill(hero.sealLabel)}>
      <defs>
        {/* top words run over the arc; bottom words run under it and read upright */}
        <path id="seal-top" d={`M ${C.x - 152},${C.y} A 152,152 0 0 1 ${C.x + 152},${C.y}`} />
        <path id="seal-bottom" d={`M ${C.x - 190},${C.y} A 190,190 0 0 0 ${C.x + 190},${C.y}`} />
      </defs>

      <g transform="rotate(-8 300 260)">
      {/* hard ink shadow, then the turning burst with its white edge */}
      <g transform="translate(9 9)">
        <polygon points={burst} fill="var(--pw-ink)" className="seal-spin" />
      </g>
      <polygon points={burst} fill="var(--pw-pink)" stroke="#fff" strokeWidth="8" strokeLinejoin="round" className="seal-spin" />
      <circle cx={C.x} cy={C.y} r="194" fill="none" stroke="#fff" strokeWidth="5" />

      <text fill="#fff" fontSize="42" letterSpacing="5" stroke="var(--pw-pink-shade)" strokeWidth="2.5" paintOrder="stroke" style={DISPLAY}>
        <textPath href="#seal-top" startOffset="50%" textAnchor="middle">{hero.sealTop}</textPath>
      </text>
      {/* the number ends just before the unit; two digits are set smaller so they fit the seal */}
      <text x="290" y="302" fill="#fff" fontSize={days > 9 ? 120 : 176} textAnchor="end" stroke="var(--pw-pink-shade)" strokeWidth="3" paintOrder="stroke" style={DISPLAY}>{days}</text>
      <text x="292" y="300" fill="#fff" fontSize="70" stroke="var(--pw-pink-shade)" strokeWidth="3" paintOrder="stroke" style={DISPLAY}>{hero.sealUnit}</text>

      {/* ribbon: orange tails folding behind a yellow band */}
      <polygon points="96,330 8,330 40,366 8,404 96,404" fill="var(--pw-orange)" stroke="var(--pw-ink)" strokeWidth="2" strokeLinejoin="round" />
      <polygon points="64,386 96,404 96,386" fill="var(--pw-orange-shade)" />
      <polygon points="504,330 592,330 560,366 592,404 504,404" fill="var(--pw-orange)" stroke="var(--pw-ink)" strokeWidth="2" strokeLinejoin="round" />
      <polygon points="536,386 504,404 504,386" fill="var(--pw-orange-shade)" />
      <rect x="64" y="312" width="472" height="74" fill="var(--pw-yellow)" stroke="var(--pw-ink)" strokeWidth="3" />
      <polygon points={star(92, 350, 12)} fill="var(--pw-pink)" />
      <polygon points={star(508, 350, 12)} fill="var(--pw-pink)" />
      <text x="300" y="374" fill="var(--pw-ink)" textAnchor="middle" style={DISPLAY}>
        <tspan fontSize="32" letterSpacing="1">{hero.sealOr} </tspan>
        <tspan fontSize="64">{hero.sealBig}</tspan>
        <tspan fontSize="32" letterSpacing="1"> {hero.sealRefund}</tspan>
      </text>

      <text fill="#fff" fontSize="33" letterSpacing="3" stroke="var(--pw-pink-shade)" strokeWidth="2" paintOrder="stroke" style={DISPLAY}>
        <textPath href="#seal-bottom" startOffset="50%" textAnchor="middle">{hero.sealBottom}</textPath>
      </text>
      </g>
    </svg>
  );
}
