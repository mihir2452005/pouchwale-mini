/**
 * A small flat drawing of the stand-up pouch for the cart's colour boxes: a zipper line when the design
 * has one, a shine when it is gloss, and a little smaller or bigger with the size.
 */
const SCALE = { s: 0.78, m: 0.89, l: 1 } as const;

export default function MiniPouch({ zipper, finish, size, className = "" }: {
  zipper: boolean; finish: "matte" | "gloss"; size: "s" | "m" | "l"; className?: string;
}) {
  const band = finish === "gloss" ? "var(--pw-yellow)" : "var(--pw-pink)";
  return (
    <svg viewBox="6 2 48 70" aria-hidden className={className} shapeRendering="geometricPrecision">
      <g transform={`translate(30 70) scale(${SCALE[size] ?? 1}) translate(-30 -70)`}>
        {/* body: a straight sealed top, sides easing out to a wider standing base */}
        <path d="M15,6 H45 Q47,6 47,8 L49.5,60 Q50,67 43,68.5 Q30,70.5 17,68.5 Q10,67 10.5,60 L13,8 Q13,6 15,6 Z"
          fill="#fff" stroke="var(--pw-ink)" strokeWidth="2.6" strokeLinejoin="round" />
        {/* top seal and tear notch */}
        <path d="M13.3,12 H46.7" stroke="var(--pw-ink)" strokeWidth="1.4" />
        <path d="M13.2,9.5 l2.4,1.2 l-2.4,1.2" fill="none" stroke="var(--pw-ink)" strokeWidth="1" />
        {zipper && <path d="M13.6,18 H46.4" stroke="var(--pw-ink)" strokeWidth="2" strokeDasharray="2 1.5" />}
        {/* the brand label band */}
        <rect x="14.6" y="33" width="30.8" height="10" rx="2" fill={band} stroke="var(--pw-ink)" strokeWidth="1.8" />
        <rect x="21" y="25" width="18" height="4" rx="2" fill="var(--pw-ink)" />
        {/* plain white bottom gusset */}
        <path d="M11.2,59 Q30,64 48.8,59" fill="none" stroke="var(--pw-ink)" strokeWidth="1.3" />
        {finish === "gloss" && <path d="M18.5,14 Q16.5,34 17.5,54" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="2.4" strokeLinecap="round" />}
        {finish === "gloss" && <path d="M18.5,14 Q16.5,34 17.5,54" fill="none" stroke="var(--pw-blue)" strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" transform="translate(2 0)" />}
      </g>
    </svg>
  );
}
