import type { FinishId } from "./catalog";
import { DEFAULT_SHEET, type SheetSetup } from "./po-sheet";

/**
 * How a variant is made after the customer approves its artwork: a DG code, one production order (PO) and five stages.
 * A stage only shows the jobs that are done in the stage before it. Shared by the screens and the server.
 */
export const STAGES = ["printing", "lamination", "slitting", "pouching", "dispatch"] as const;
export type Stage = (typeof STAGES)[number];
export type JobStage = Stage | "done";
export const STAGE_LABEL: Record<JobStage, string> = {
  printing: "Printing", lamination: "Lamination", slitting: "Slitting", pouching: "Pouching", dispatch: "Dispatch", done: "Dispatched",
};
export const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);
export const nextStage = (s: Stage): JobStage => STAGES[STAGES.indexOf(s) + 1] ?? "done";
export const stagePerm = (s: Stage) => `production.${s}` as const;

/** new_file: the customer was asked for a new file; designing: with the designer; proof: waiting for the customer; changes: the customer asked for changes. */
export type ArtStep = "new_file" | "designing" | "proof" | "changes" | "approved";
export const ART_LABEL: Record<ArtStep, string> = {
  new_file: "Waiting for a new file", designing: "With the designer", proof: "Waiting for the customer’s approval", changes: "Customer asked for changes", approved: "Approved by the customer",
};

export type Layer = { material: string; micron: number | null };
export type ProductionSetup = {
  /** the three layers printed on a new PO, for each finish */
  layers: Record<FinishId, Layer[]>;
  /** managers may record an approval the customer gave by phone or WhatsApp */
  phoneApproval: boolean;
  /** the boxes of the production order PDF that are the same on every PO, or for every pouch of a size */
  sheet: SheetSetup;
};
export const LAYER_COUNT = 3;
const INNER: Layer[] = [{ material: "White METPET", micron: 23 }, { material: "Natural LowSIT LDPE", micron: 50 }];
/** The layers the owner named; changed at Admin → Production setup. */
export const DEFAULT_SETUP: ProductionSetup = {
  layers: { matte: [{ material: "Matt BOPP", micron: 20 }, ...INNER], gloss: [{ material: "PET", micron: 12 }, ...INNER] }, phoneApproval: false,
  sheet: { all: DEFAULT_SHEET, size: { s: {}, m: {}, l: {} } },
};

/** A layer saved without a material shows the standard one of the finish: POs from before the layers were set have them too. */
export const fillLayers = (saved: Layer[], standard: Layer[]) => saved.map((l, i) => (l.material.trim() ? l : standard[i] ?? l));

/** The financial year of that moment in India, April to March: "26-27". */
export function financialYear(at: Date) {
  const ist = new Date(at.getTime() + 330 * 60000);
  const start = ist.getUTCFullYear() - (ist.getUTCMonth() < 3 ? 1 : 0);
  const two = (y: number) => String(y % 100).padStart(2, "0");
  return `${two(start)}-${two(start + 1)}`;
}

export const poNumber = (j: { poYear: string | null; poSeq: number | null }) => (j.poYear && j.poSeq ? `${j.poYear}/${j.poSeq}` : null);
export const layerText = (l: Layer) => [l.material || "Material not set", l.micron ? `${l.micron} micron` : ""].filter(Boolean).join(", ");
export const totalMicron = (layers: Layer[]) => layers.reduce((n, l) => n + (l.micron ?? 0), 0);

/** Where an order stands, from its variants: only once every one is approved does it move on. */
export function orderStatusOf(jobs: { art: ArtStep; stage: JobStage | null }[], variants: number) {
  if (jobs.length < variants || jobs.some(j => j.art !== "approved")) return "artwork_pending" as const;
  if (jobs.every(j => j.stage === "done")) return "dispatched" as const;
  return jobs.some(j => j.stage !== "printing") ? "in_production" as const : "artwork_approved" as const;
}
