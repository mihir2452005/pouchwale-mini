import type { LegalDocument } from "./docs";

/** The words of one policy: in the slide-in panel (under its h2) and on the policy's own page (under its h1). */
export default function LegalText({ doc, heading: H = "h3" }: { doc: LegalDocument; heading?: "h2" | "h3" }) {
  return (
    <>
      <p className="lead pt-6">{doc.intro}</p>
      <div className="mt-6 border-t-2 border-ink">
        {doc.sections.map((s, i) => (
          <section key={s.title} className="grid gap-2 border-b-2 border-ink py-6 sm:grid-cols-[48px_1fr]">
            <span aria-hidden className="h-display text-[26px] text-pink-shade">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <H className="pw-h4">{s.title}</H>
              <div className="mt-3 space-y-3 text-[16px] font-medium leading-[1.7] text-fg2">{s.body}</div>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
