"use client";

import type { Layer } from "@/lib/production";

/** The three layers of a pouch: material and micron. */
export function LayerInputs({ layers, onChange, name }: { layers: Layer[]; onChange: (l: Layer[]) => void; name: string }) {
  const set = (i: number, p: Partial<Layer>) => onChange(layers.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <div className="grid gap-3">
      {layers.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_110px] gap-3">
          <label><span className="field-label">Layer {i + 1}: material</span>
            <input className="field" value={l.material} maxLength={80} aria-label={`Layer ${i + 1} material for ${name}`} onChange={e => set(i, { material: e.target.value })} /></label>
          <label><span className="field-label">Micron</span>
            <input className="field" type="number" min={0.1} step="any" max={2000} value={l.micron ?? ""} aria-label={`Layer ${i + 1} micron for ${name}`} onChange={e => set(i, { micron: e.target.value === "" ? null : Number(e.target.value) })} /></label>
        </div>
      ))}
    </div>
  );
}
