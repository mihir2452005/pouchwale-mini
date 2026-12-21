/**
 * Turning the All India Pincode Directory (one row per post office) into one entry per pincode: its district (the
 * city), state, the town of its main post office, and whether it lies inside the city.
 * Shared by the server (download from data.gov.in) and the admin's browser (CSV upload).
 */

export const PIN_RE = /^[1-9]\d{5}$/;
/** fewer pincodes than this means a cut-off download or the wrong file: the saved list is kept */
export const MIN_PINCODES = 15000;
/** raised when the way rows are worked out changes: older saved lists are flagged to be loaded again */
export const PINCODE_RULES = 3;

/** "NORTH WEST DELHI" → "North West Delhi", "RAIGARH(MH)" → "Raigarh(MH)" */
export function tidyName(s: string) {
  return s.trim().replace(/\s+/g, " ").toLowerCase()
    .replace(/(^|[\s\-(./&])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
    .replace(/\(([a-z]{1,3})\)/gi, (_, c: string) => `(${c.toUpperCase()})`);
}

/** "KADI S.O" → "Kadi", "Disa Mukhya Dak Ghar" → "Disa", "Piplod (Surat) S.O" → "Piplod", "Mansa SO Gandhi Nagar" → "Mansa", "Ahmedabad G.P.O." → "Ahmedabad" */
export function officeTown(name: string) {
  return tidyName(name)
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+(g\.?\s?p\.?\s?o|h\.?\s?o|s\.?\s?o|b\.?\s?o|p\.?\s?o|(mukhya|up|upa|shakha)?\s*dak\s*ghar)\b\.?.*$/i, "")
    // post office shorthand after the place name: "Morbi Mdg", "Kolhapur Rs", "Nadiad I.E." (not "City": Electronics City)
    .replace(/(\s+(mdg|mdy|rs|r\.s\.?|rly\.?\s?stn|railway station|i\.?\s?e\.?|ind\.?\s?estate|industrial estate|industrial area|society area|cantt\.?|mkt\.?\s?yard|market yard))+$/i, "")
    .replace(/\s+/g, " ").trim();
}

/* ---------- everyday names ---------- */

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
  punecity: "Pune",
  "24paraganasnorth": "North 24 Parganas", "24parganasnorth": "North 24 Parganas", north24paraganas: "North 24 Parganas",
  "24paraganassouth": "South 24 Parganas", "24parganassouth": "South 24 Parganas", south24paraganas: "South 24 Parganas",
  gandhinagar: "Gandhinagar", sabarkantha: "Sabarkantha", banaskantha: "Banaskantha", panchmahals: "Panchmahal",
};
export const nameKey = (s: string) => s.toLowerCase().replace(/[\s.\-()]/g, "");
/** nameKey forgiving doubled letters, so the post office's "Kolkatta" matches Kolkata */
const looseKey = (s: string) => nameKey(s).replace(/(.)\1+/g, "$1");

/** A town's everyday name ("Mahesana" → "Mehsana"), anything else as it is. */
export const everydayTown = (town: string) => CITY_FIXES[nameKey(town)] ?? town;

/** "South East" in Delhi → "Delhi", "Bengaluru Urban" → "Bengaluru", anything else as it is. */
export function everydayCity(city: string, state: string) {
  if (nameKey(state).includes("delhi")) return nameKey(city) === "newdelhi" ? "New Delhi" : "Delhi";
  return everydayTown(city);
}

/**
 * What the city box offers for a pincode, best guess first: the town for town and village pincodes (382715 → Kadi,
 * then Mehsana), the city for city pincodes (380009 → Ahmedabad; 400101 → Mumbai, then Kandivali where the city is
 * less certain). One choice when town and city are the same ("Morbi Mdg" is Morbi).
 */
export function cityChoices(e: { city: string; state: string; town?: string | null; urban?: boolean | null }) {
  const city = everydayCity(e.city, e.state);
  const town = e.town && !nameKey(e.state).includes("delhi") ? everydayTown(officeTown(e.town)) : null;
  // the same place, or a post office named after it ("Morbi Mdg", "Gurgaon South City II" in Gurugram)
  if (!town || looseKey(town) === looseKey(city) || looseKey(everydayTown(town.split(" ")[0])) === looseKey(city)) return [city];
  return e.urban ? [city, town] : [town, city];
}

/* ---------- reading the directory ---------- */

type Office = { district: string; state: string; town: string; kind: "H" | "S" | "B"; delivers: boolean; at: [number, number] | null };
const kindOf = (t: string): Office["kind"] => (/^h/i.test(t.trim()) ? "H" : /^b/i.test(t.trim()) ? "B" : "S");

/** A post office's map position, if it has a believable one in India. */
function position(lat: unknown, lon: unknown): [number, number] | null {
  const a = Number(lat), b = Number(lon);
  return a >= 6 && a <= 38 && b >= 68 && b <= 98 ? [a, b] : null;
}
const middle = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
/** km between two positions (flat-earth: fine for the 15 km asked here) */
const km = (p: [number, number], q: [number, number]) =>
  Math.hypot((p[0] - q[0]) * 111, (p[1] - q[1]) * 111 * Math.cos((p[0] * Math.PI) / 180));
/** a pincode this close to its city's head post office is part of the city, villages or not (Naroda in Ahmedabad) */
const SUBURB_KM = 15;

/** Collects post offices, then works out each pincode's entry once all are in (see rows()). */
export class PincodeTally {
  private seen = new Map<string, Office[]>();
  offices = 0;

  add(pincode: unknown, district: unknown, state: unknown, office?: unknown, type?: unknown, delivery?: unknown, lat?: unknown, lon?: unknown) {
    const pin = String(pincode ?? "").trim().replace(/\.0+$/, ""); // the API sends pincodes as numbers
    const d = tidyName(String(district ?? ""));
    if (!PIN_RE.test(pin) || !d || d.length > 80) return;
    this.offices++;
    const list = this.seen.get(pin) ?? [];
    list.push({
      district: d, state: tidyName(String(state ?? "")).slice(0, 80),
      town: officeTown(String(office ?? "")).slice(0, 80), kind: kindOf(String(type ?? "S")),
      delivers: !/non/i.test(String(delivery ?? "Delivery")), at: position(lat, lon),
    });
    this.seen.set(pin, list);
  }

  rows(): PincodeRow[] {
    // a city's pincodes start like its own head post office's (Ahmedabad G.P.O. is 380001). Three sets of cities by
    // pincode start: core (first four digits of a city head office ending 0xx, like 3800), near (first four digits of
    // any city head office: Thane 4006) and wide (first three digits: 560 for all of Bengaluru)
    const core = new Map<string, Set<string>>(), near = new Map<string, Set<string>>(), wide = new Map<string, Set<string>>();
    const put = (m: Map<string, Set<string>>, k: string, v: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
    /** where each city's head post office is, and its pincode */
    const centre = new Map<string, { at: [number, number]; pin: string }>();
    for (const [pin, list] of this.seen) for (const o of list) {
      if (o.kind !== "H" || !o.town) continue;
      const city = everydayCity(o.district, o.state);
      if (looseKey(everydayCity(o.town, o.state)) !== looseKey(city)) continue;
      if (pin[3] === "0") put(core, pin.slice(0, 4), city);
      if (pin[3] === "0" && o.at && !centre.has(city)) centre.set(city, { at: o.at, pin });
      put(near, pin.slice(0, 4), city);
      put(wide, pin.slice(0, 3), city);
    }
    const cityNames = new Set([...wide.values()].flatMap(c => [...c].map(looseKey)));
    const only = (set?: Set<string>) => (set?.size === 1 ? [...set][0] : null);
    return [...this.seen].map(([pincode, list]) => {
      // one pincode covers several post offices, and an odd one can sit in the next district: take the district most share
      const count = new Map<string, number>();
      for (const o of list) count.set(o.district, (count.get(o.district) ?? 0) + 1);
      const city = [...count].sort((a, b) => b[1] - a[1])[0][0];
      const mine = list.filter(o => o.district === city);
      const state = mine[0].state;
      // the main post office: delivering first, then head, sub, branch; the shortest name ("Kadi" before "Kadi Mkt Yard")
      const main = mine.filter(o => o.town)
        .sort((a, b) => Number(b.delivers) - Number(a.delivers) || "HSB".indexOf(a.kind) - "HSB".indexOf(b.kind) || a.town.length - b.town.length)[0];
      const town = main?.town ?? null;
      // several village branch offices make it a town or village pincode; a city's edge can have one or two (Bellandur)
      const villages = mine.filter(o => o.kind === "B" && o.delivers).length >= 3;
      // the core of a city, even when filed under the next district (700091, Salt Lake, is Kolkata)
      const inCore = only(core.get(pincode.slice(0, 4)));
      if (inCore) return { pincode, city: inCore, state, town: null, urban: true };
      if (!villages) {
        const inNear = only(near.get(pincode.slice(0, 4)));
        if (inNear) return { pincode, city: inNear, state, town: null, urban: true };
        // the newer parts of a city: 560103 is Bengaluru, 700102 is Kolkata; the area stays as a second choice
        const inCity = only(wide.get(pincode.slice(0, 3)));
        if (inCity) return { pincode, city: inCity, state, town, urban: true };
        // in a city's own district without villages (Kandivali in Mumbai, Chandlodia in Ahmedabad): the city first,
        // the area as a choice
        if (cityNames.has(looseKey(everydayCity(city, state)))) return { pincode, city, state, town, urban: true };
      }
      // a suburb with villages still in it (Naroda, Rajarhat): close to the head post office of a city in the same
      // postal region (first two digits). Positions are the middle of its offices', since a few are recorded far off
      const spots = list.flatMap(o => (o.at ? [o.at] : []));
      if (spots.length) {
        const here: [number, number] = [middle(spots.map(s => s[0])), middle(spots.map(s => s[1]))];
        const close = [...centre].filter(([, c]) => c.pin.slice(0, 2) === pincode.slice(0, 2))
          .map(([name, c]) => ({ name, d: km(here, c.at) })).filter(c => c.d <= SUBURB_KM).sort((a, b) => a.d - b.d)[0];
        if (close) return { pincode, city: close.name, state, town, urban: true };
      }
      return { pincode, city, state, town, urban: false };
    });
  }
}

export type PincodeRow = { pincode: string; city: string; state: string; town: string | null; urban: boolean | null };

/** Compact form for sending from the browser: { state: "pincode|city|town|urban\n…" }. */
export function packRows(rows: PincodeRow[]) {
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.state] ??= []).push(`${r.pincode}|${r.city}|${r.town ?? ""}|${r.urban ? 1 : 0}`);
  return Object.fromEntries(Object.entries(out).map(([s, l]) => [s, l.join("\n")]));
}

export function unpackRows(packed: Record<string, string>): PincodeRow[] {
  return Object.entries(packed).flatMap(([state, lines]) => lines.split("\n").map(l => {
    const [pincode, city, town, urban] = l.split("|");
    return { pincode, city, state, town: town || null, urban: urban === "1" };
  }));
}

/** Splits the packed list into parts of about `max` characters, so each upload stays small. */
export function splitPacked(packed: Record<string, string>, max = 400_000) {
  const parts: Record<string, string[]>[] = [];
  let part: Record<string, string[]> = {}, size = 0;
  for (const [state, lines] of Object.entries(packed)) for (const line of lines.split("\n")) {
    if (size + line.length + state.length > max && size > 0) { parts.push(part); part = {}; size = 0; }
    if (!part[state]) size += state.length;
    (part[state] ??= []).push(line);
    size += line.length + 1;
  }
  if (size > 0) parts.push(part);
  return parts.map(p => Object.fromEntries(Object.entries(p).map(([s, l]) => [s, l.join("\n")])));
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

/** Finds the directory CSV's columns, whatever their exact headings. Office name, type and delivery are optional. */
export function tallyCsv(text: string) {
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  const col = (...names: string[]) => (head ?? []).findIndex(h => names.includes(h.trim().toLowerCase().replace(/[\s_]/g, "")));
  const pin = col("pincode", "pin"), district = col("district", "districtname"), state = col("statename", "state");
  const office = col("officename", "officename(bo/so/ho)", "office"), type = col("officetype", "branchtype"), delivery = col("delivery", "deliverystatus");
  const lat = col("latitude", "lat"), lon = col("longitude", "long", "lon", "lng");
  if (pin < 0 || district < 0 || state < 0) return null;
  const tally = new PincodeTally();
  for (const r of rows) tally.add(r[pin], r[district], r[state], office < 0 ? "" : r[office], type < 0 ? "S" : r[type], delivery < 0 ? "Delivery" : r[delivery], lat < 0 ? null : r[lat], lon < 0 ? null : r[lon]);
  return tally;
}
