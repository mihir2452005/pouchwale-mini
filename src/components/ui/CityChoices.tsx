"use client";

/** The likely cities for a pincode as taps under the city box (Kadi · Mehsana); the chosen one is highlighted. */
export default function CityChoices({ choices, value, onPick, label, compact }: {
  choices: string[]; value: string; onPick: (city: string) => void; label: string; compact?: boolean;
}) {
  if (choices.length < 2) return null;
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap gap-2 ${compact ? "mt-1.5" : "mt-2"}`}>
      {choices.map(c => {
        const on = c.trim().toLowerCase() === value.trim().toLowerCase();
        return (
          <button key={c} type="button" aria-pressed={on} onClick={() => onPick(c)}
            className={`rounded-full border-2 border-ink font-extrabold transition-colors ${compact ? "px-3 py-1 text-[12px]" : "px-3.5 py-1.5 text-[13px]"} ${on ? "bg-yellow" : "bg-white hover:bg-yellow-tint"}`}>
            {c}
          </button>
        );
      })}
    </div>
  );
}
