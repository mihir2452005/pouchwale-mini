import type { CSSProperties } from "react";

/**
 * The hero's wave ribbon: eight flat pouches ride a yellow wave across the bottom of the hero, bobbing and
 * leaning with it. Pure CSS (see .pw-rider / .pw-bob / .pw-tilt in globals.css), decorative, hidden from
 * screen readers, and it stands still when motion is reduced.
 */

const BODY = "M10 4H70Q73 4 73.2 7L77 104Q77.4 116 66 116H14Q2.6 116 3 104L6.8 7Q7 4 10 4Z";
const TOP = "M10 4H70Q73 4 73.2 7L73.6 17H6.4L6.8 7Q7 4 10 4Z";
const INK = "#111111", WHITE = "#FFFFFF";

// film, top seal, lettering, band, band mark
const LOOKS = [
  { film: "#F3E33F", seal: "#D9C92A", text: INK, band: "#FE4587", mark: WHITE },
  { film: WHITE, seal: "#FFB5D1", text: INK, band: "#FE4587", mark: WHITE },
  { film: "#FF561D", seal: "#DB3E0B", text: WHITE, band: "#F3E33F", mark: INK },
  { film: "#FE4587", seal: "#D52A6C", text: WHITE, band: "#F3E33F", mark: INK },
] as const;

const WAVE =
  "M0 30C32.61 43.32 63.81 56 100 56C136.19 56 167.39 43.32 200 30C232.61 16.68 263.81 4 300 4C336.19 4 367.39 16.68 400 30" +
  "C432.61 43.32 463.81 56 500 56C536.19 56 567.39 43.32 600 30C632.61 16.68 663.81 4 700 4C736.19 4 767.39 16.68 800 30" +
  "C832.61 43.32 863.81 56 900 56C936.19 56 967.39 43.32 1000 30C1032.61 16.68 1063.81 4 1100 4C1136.19 4 1167.39 16.68 1200 30";

function MiniPouch({ look }: { look: (typeof LOOKS)[number] }) {
  const letters = { textAnchor: "middle", fontWeight: 800, fontSize: 11, fill: look.text, style: { fontFamily: "var(--font-mulish), sans-serif" } } as const;
  return (
    <svg viewBox="0 0 84 124" width="84" height="124" className="block overflow-visible">
      <path d={BODY} transform="translate(4 4)" fill={INK} />
      <path d={BODY} fill={look.film} />
      <path d={TOP} fill={look.seal} />
      <path d="M6.2 24H73.8" stroke={INK} strokeWidth="1.5" />
      <text x="40" y="45" {...letters}>YOUR</text>
      <text x="40" y="57" {...letters}>BRAND</text>
      <path d="M4.5 67H75.5L76.3 87H3.7Z" fill={look.band} />
      <rect x="24" y="75.5" width="32" height="3" rx="1.5" fill={look.mark} />
      <path d={BODY} fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export default function WaveRibbon() {
  return (
    <div aria-hidden className="pw-wave relative h-[240px] overflow-hidden">
      <div className="relative h-[240px] w-full min-w-[960px]">
        <svg viewBox="0 0 1200 110" preserveAspectRatio="none" className="absolute left-[-8%] top-[130px] block h-[110px] w-[120%]">
          <path d={`${WAVE}V110H0Z`} fill="#F3E33F" />
          <path d={WAVE} fill="none" stroke={INK} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="pw-rider absolute top-0 h-[160px] w-0" style={{ "--i": i } as CSSProperties}>
            <div className="pw-bob absolute bottom-0 left-0 h-0 w-0">
              <div className="pw-tilt absolute -bottom-2 -left-10 h-[124px] w-[84px] origin-[40px_116px]">
                <MiniPouch look={LOOKS[i % LOOKS.length]} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
