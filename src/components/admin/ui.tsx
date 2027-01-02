import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Download, Search } from "lucide-react";
import { cleanText, offsetFrom } from "@/lib/params";

/** Shared building blocks for admin screens (server-safe: no hooks). */

export function PageHeader({ eyebrow, title, intro, actions }: { eyebrow?: string; title: string; intro?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow text-pink-shade">{eyebrow}</p>}
        <h1 className="pw-h2 mt-2 break-words">{title}</h1>
        {intro && <p className="mt-3 max-w-[70ch] text-[16px] font-medium leading-[1.5] text-fg2">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </header>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`stamp p-5 md:p-6 ${className}`}>{children}</section>;
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="stamp p-8 text-center md:p-12">
      <p className="pw-h4">{title}</p>
      {body && <p className="mx-auto mt-2 max-w-[50ch] text-[16px] font-medium text-fg2">{body}</p>}
    </div>
  );
}

const TONES: Record<string, string> = {
  placed: "bg-yellow", artwork_pending: "bg-orange-tint", artwork_approved: "bg-blue-tint", in_production: "bg-blue-tint", quality_check: "bg-blue-tint",
  queued: "bg-yellow-tint", dispatched: "bg-pink-tint", delivered: "bg-ink text-white", cancelled: "bg-white line-through",
  new: "bg-pink text-white", contacted: "bg-yellow", sent: "bg-blue-tint", closed: "bg-white", paid: "bg-blue-tint", refunded: "bg-orange-tint", part_refunded: "bg-orange-tint",
};
const LABELS: Record<string, string> = { artwork_pending: "artwork pending", quality_check: "quality checked", queued: "waiting", unpaid: "not paid" };
export const statusLabel = (s: string) => LABELS[s] ?? s.replace(/_/g, " ");
export function Status({ value }: { value: string }) {
  return <span className={`inline-block shrink-0 self-start whitespace-nowrap rounded-full border-2 border-ink px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.04em] ${TONES[value] ?? "bg-white"}`}>{statusLabel(value)}</span>;
}

/** A table. On phones each row becomes a card with the column names beside the values (see .cards in admin.css);
    on other small screens it scrolls sideways, with a shadow at the edge that has more columns. */
export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  const names = Object.fromEntries(head.flatMap((h, i) => (typeof h === "string" && h ? [[`--h${i + 1}`, JSON.stringify(h)]] : []))) as CSSProperties;
  return (
    <div className="cards admin-scroll stamp relative overflow-x-auto p-0" style={names}>
      <table className="w-full min-w-[720px] border-collapse text-left text-[15px]">
        <thead className="border-b-2 border-ink bg-yellow">
          <tr>{head.map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-4 py-3 text-[12px] font-extrabold uppercase tracking-[0.04em]">{h}</th>)}</tr>
        </thead>
        <tbody className="[&>tr]:border-b-2 [&>tr]:border-ink/10 [&>tr:last-child]:border-0 [&_td]:px-4 [&_td]:py-3 [&_td]:align-top">{children}</tbody>
      </table>
    </div>
  );
}

/** GET filter bar: keeps filters in the address, so a filtered view can be bookmarked or shared, and exports match it. */
export function Filters({ q, status, statuses, from, to, placeholder, exportHref, more = [] }: {
  q?: string; status?: string; statuses?: readonly string[]; from?: string; to?: string; placeholder: string; exportHref?: string;
  more?: { name: string; label: string; value?: string; options: [string, string][] }[];
}) {
  return (
    <form className="mb-6 flex flex-wrap items-end gap-3" role="search">
      <label className="min-w-[220px] flex-1">
        <span className="field-label">Search</span>
        <span className="relative block">
          <Search size={17} strokeWidth={2.4} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-fg2" />
          <input name="q" defaultValue={q} placeholder={placeholder} className="field !pl-11" />
        </span>
      </label>
      {statuses && (
        <label>
          <span className="field-label">Status</span>
          <select name="status" defaultValue={status ?? ""} className="field min-w-[170px] capitalize">
            <option value="">All</option>
            {statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </label>
      )}
      {more.map(m => (
        <label key={m.name}>
          <span className="field-label">{m.label}</span>
          <select name={m.name} defaultValue={m.value ?? ""} className="field min-w-[170px]">
            <option value="">All</option>
            {m.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        </label>
      ))}
      <label><span className="field-label">From</span><input type="date" name="from" defaultValue={from} className="field" /></label>
      <label><span className="field-label">To</span><input type="date" name="to" defaultValue={to} className="field" /></label>
      <button className="btn btn-ink">Apply</button>
      {exportHref && <a href={exportHref} className="btn btn-yellow"><Download size={17} strokeWidth={2.4} aria-hidden /> Excel</a>}
    </form>
  );
}

export function Pager({ total, limit, offset, base }: { total: number; limit: number; offset: number; base: URLSearchParams }) {
  if (total <= limit) return <p className="meta mt-4">{total} {total === 1 ? "row" : "rows"}</p>;
  const at = (o: number) => { const p = new URLSearchParams(base); p.set("offset", String(o)); return `?${p}`; };
  return (
    <nav aria-label="Pages" className="mt-5 flex flex-wrap items-center justify-between gap-4">
      <p className="meta">{offset + 1}–{Math.min(offset + limit, total)} of {total}</p>
      <div className="flex gap-3">
        {offset > 0 ? <Link className="btn btn-outline" href={at(Math.max(0, offset - limit))}>Previous</Link> : <span />}
        {offset + limit < total && <Link className="btn btn-outline" href={at(offset + limit)}>Next</Link>}
      </div>
    </nav>
  );
}

export const fmtDateTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";

/** Reads a page's searchParams into plain strings. */
export async function readParams(sp: Promise<Record<string, string | string[] | undefined>>) {
  const raw = await sp;
  const get = (k: string) => { const v = raw[k]; return cleanText(Array.isArray(v) ? v[0] : v); };
  const qs = new URLSearchParams();
  for (const k of ["q", "status", "step", "seen", "from", "to", "sort", "days"]) { const v = get(k); if (v) qs.set(k, v); }
  return { get, qs, offset: offsetFrom(get("offset")) };
}
