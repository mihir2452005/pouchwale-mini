"use client";

import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import LegalLink from "@/components/legal/LegalLink";
import { useFill } from "./SiteProvider";

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const LEGAL_DOCS = ["privacy", "cookies", "terms"] as const;

/** Text with [words](link): ?legal=… opens a policy panel, /… is a page link, /….pdf opens a file, mailto:/tel:/https: are plain links. */
function inline(text: string, linkClass: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out.push(text.slice(last, m.index));
    const [, label, href] = m;
    const legal = href.match(/^\?legal=(\w+)$/)?.[1] as (typeof LEGAL_DOCS)[number] | undefined;
    const key = `${m.index}`;
    if (legal && LEGAL_DOCS.includes(legal)) out.push(<LegalLink key={key} doc={legal} className={linkClass}>{label}</LegalLink>);
    // a file (a PDF) opens in a tab of its own
    else if (/^\/.*\.\w+$/.test(href)) out.push(<a key={key} href={href} target="_blank" rel="noopener" className={linkClass}>{label}</a>);
    else if (href.startsWith("/")) out.push(<Link key={key} href={href} className={linkClass}>{label}</Link>);
    else if (/^(https?:|mailto:|tel:)/.test(href)) out.push(<a key={key} href={href} className={linkClass} rel="noopener noreferrer">{label}</a>);
    else out.push(label);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** Turns emails written in the text into mail links, so an email typed into a text stays clickable. */
function withEmails(text: string, linkClass: string): ReactNode[] {
  return text.split(/([\w.+-]+@[\w-]+\.[\w.]+)/g).map((part, i) =>
    i % 2 ? <a key={i} href={`mailto:${part}`} className={linkClass}>{part}</a> : <Fragment key={i}>{inline(part, linkClass)}</Fragment>);
}

/**
 * Renders admin-written text safely (no HTML): a blank line starts a new paragraph, lines starting "- " become a list,
 * [words](link) becomes a link, and {tokens} are filled with live company and catalog details.
 */
export default function RichText({ text, linkClass = "link-line text-ink", className }: { text: string; linkClass?: string; className?: string }) {
  const fill = useFill();
  const blocks = fill(text).trim().split(/\n\s*\n/);
  return (
    <div className={className}>
      {blocks.map((block, i) => {
        const rows = block.split("\n").map(r => r.trim()).filter(Boolean);
        if (rows.length && rows.every(r => r.startsWith("- "))) {
          return <ul key={i} className="space-y-2">{rows.map((r, j) => <li key={j}>{withEmails(r.slice(2), linkClass)}</li>)}</ul>;
        }
        return <p key={i}>{withEmails(rows.join(" "), linkClass)}</p>;
      })}
    </div>
  );
}
