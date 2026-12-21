/**
 * Turning the All India Pincode Directory (one row per post office) into one city and state per pincode.
 * Shared by the server (download from data.gov.in) and the admin's browser (CSV upload).
 */

export const PIN_RE = /^[1-9]\d{5}$/;
/** fewer pincodes than this means a cut-off download or the wrong file: the saved list is kept */
export const MIN_PINCODES = 15000;

/** "NORTH WEST DELHI" → "North West Delhi", "RAIGARH(MH)" → "Raigarh(MH)" */
export function tidyName(s: string) {
  return s.trim().replace(/\s+/g, " ").toLowerCase()
    .replace(/(^|[\s\-(./&])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
    .replace(/\(([a-z]{1,3})\)/gi, (_, c: string) => `(${c.toUpperCase()})`);
}

/** Collects post offices and, per pincode, keeps the district (and its state) that most of its offices share. */
export class PincodeTally {
  private seen = new Map<string, Map<string, { n: number; state: string }>>();
  offices = 0;

  add(pincode: unknown, district: unknown, state: unknown) {
    const pin = String(pincode ?? "").trim().replace(/\.0+$/, ""); // the API sends pincodes as numbers
    const city = tidyName(String(district ?? ""));
    if (!PIN_RE.test(pin) || !city || city.length > 80) return;
    this.offices++;
    const byCity = this.seen.get(pin) ?? new Map();
    const hit = byCity.get(city) ?? { n: 0, state: tidyName(String(state ?? "")).slice(0, 80) };
    hit.n++;
    byCity.set(city, hit);
    this.seen.set(pin, byCity);
  }

  rows() {
    return [...this.seen].map(([pincode, byCity]) => {
      const [city, { state }] = [...byCity].sort((a, b) => b[1].n - a[1].n)[0];
      return { pincode, city, state };
    });
  }
}

export type PincodeRow = { pincode: string; city: string; state: string };

/** Compact form for sending from the browser: { state: "pincode|city\npincode|city…" }, well under the upload limit. */
export function packRows(rows: PincodeRow[]) {
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.state] ??= []).push(`${r.pincode}|${r.city}`);
  return Object.fromEntries(Object.entries(out).map(([s, l]) => [s, l.join("\n")]));
}

export function unpackRows(packed: Record<string, string>): PincodeRow[] {
  return Object.entries(packed).flatMap(([state, lines]) => lines.split("\n").map(l => {
    const [pincode, city] = l.split("|");
    return { pincode, city, state };
  }));
}

/** Reads a CSV file's text into rows of fields (quotes and commas inside quotes handled). */
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(f => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f !== "")) rows.push(row);
  return rows;
}

/** Finds the pincode, district and state columns of the directory CSV, whatever their exact headings. */
export function tallyCsv(text: string) {
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  const col = (...names: string[]) => (head ?? []).findIndex(h => names.includes(h.trim().toLowerCase().replace(/[\s_]/g, "")));
  const pin = col("pincode", "pin"), district = col("district", "districtname"), state = col("statename", "state");
  if (pin < 0 || district < 0 || state < 0) return null;
  const tally = new PincodeTally();
  for (const r of rows) tally.add(r[pin], r[district], r[state]);
  return tally;
}

/**
 * The directory gives official district names; customers write the city. These turn the districts people would
 * not write on a parcel into the everyday city name. Keys are compared without case, spaces, dots or hyphens.
 */
const CITY_FIXES: Record<string, string> = {
  bengaluruurban: "Bengaluru", bangaloreurban: "Bengaluru", bangalore: "Bengaluru",
  mumbaisuburban: "Mumbai",
  ahmadabad: "Ahmedabad",
  mahesana: "Mehsana",
  gautambuddhanagar: "Noida", gautambudhnagar: "Noida",
  gurgaon: "Gurugram",
  sahibzadaajitsinghnagar: "Mohali", sasnagar: "Mohali", sasnagarmohali: "Mohali",
  kamrupmetropolitan: "Guwahati", kamrupmetro: "Guwahati",
  kanpurnagar: "Kanpur",
  imphalwest: "Imphal", imphaleast: "Imphal",
  southandaman: "Port Blair", southandamans: "Port Blair",
  medchalmalkajgiri: "Hyderabad", medchal: "Hyderabad",
  rangareddy: "Hyderabad", rangareddi: "Hyderabad", kvrangareddy: "Hyderabad",
};
const fixKey = (s: string) => s.toLowerCase().replace(/[\s.\-()]/g, "");

/** "South East" in Delhi → "Delhi", "Bengaluru Urban" → "Bengaluru", anything else as it is. */
export function everydayCity(city: string, state: string) {
  if (fixKey(state).includes("delhi")) return fixKey(city) === "newdelhi" ? "New Delhi" : "Delhi";
  return CITY_FIXES[fixKey(city)] ?? city;
}
