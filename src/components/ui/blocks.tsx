import { Fragment, type ReactNode } from "react";

/** Section heading with masked lines that rise in (inside a <Reveal>). */
export function SectionTitle({ lines, eyebrow, className = "pw-h1", as: Tag = "h2" }: {
  lines: string[]; eyebrow?: string; className?: string; as?: "h2" | "h3";
}) {
  return (
    <>
      {eyebrow && <p data-reveal className="eyebrow mb-4 text-fg2">{eyebrow}</p>}
      <Tag data-reveal="lines" className={className}>
        {lines.map(l => <span key={l} className="line-mask"><span>{l}</span></span>)}
      </Tag>
    </>
  );
}

/** "Rice | Grains | Snacks" market list, with the pipes kept quiet. */
export function PipeList({ value, className = "" }: { value: string; className?: string }) {
  const items = value.split("|").map(s => s.trim());
  return (
    <p className={className}>
      {items.map((s, i) => (
        // the space between items sits outside the no-wrap span, so the list breaks between items, never inside one
        <Fragment key={s}>
          <span className="whitespace-nowrap">
            {s}{i < items.length - 1 && <><span aria-hidden className="pl-2 opacity-60">|</span><span className="sr-only">,</span></>}
          </span>{" "}
        </Fragment>
      ))}
    </p>
  );
}

/** Closing call-to-action card on a white page. */
export function CtaCard({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div data-reveal className="flex flex-col items-start justify-between gap-8 rounded-[20px] border-[3px] border-ink bg-yellow p-8 shadow-pw-lg md:flex-row md:items-center md:p-12">
      <div>
        <p className="pw-h2 max-w-[18ch]">{title}</p>
        <p className="mt-3 max-w-[48ch] text-[18px] font-bold leading-[1.5]">{body}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-6">{children}</div>
    </div>
  );
}
