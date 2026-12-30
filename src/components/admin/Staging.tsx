"use client";

import { useEffect } from "react";
import { Eye, RotateCcw, Upload } from "lucide-react";
import { discardContentDraft, discardPricingDraft, publishContent, publishPricing } from "@/app/admin/actions";
import { useSave } from "./useSave";

/** Opens the shop in preview, with unpublished changes, in a new tab. */
export function PreviewLink({ to = "/", label = "Preview on the shop" }: { to?: string; label?: string }) {
  return (
    <a href={`/admin/preview?to=${encodeURIComponent(to)}`} target="_blank" rel="noopener" className="btn btn-outline">
      <Eye size={16} strokeWidth={2.4} aria-hidden /> {label}
    </a>
  );
}

/** Says whether there are unpublished changes. Words, not only colour. */
export function DraftBadge({ drafted }: { drafted: boolean }) {
  return drafted
    ? <span className="chip !bg-orange !text-white">Unpublished changes</span>
    : <span className="chip !bg-blue-tint">Live</span>;
}

/** For someone who may not send to the live website. Emails and PDFs are made on this site, so those do change at once. */
const HERE_ONLY = "“Save on v1” changes this site, and the emails and PDFs customers get, at once. The live website keeps what it shows until a superadmin sends it. “Save draft” keeps it for later.";

/**
 * The staging bar of one content section or of the price list: what is live, preview, publish, discard.
 * `goesLive` is off for someone whose changes a superadmin still has to send to the live website.
 * `drafted` is whether a saved draft differs from what is live. `preview` is off where the screen shows its own preview.
 */
export function StagingBar({ target, drafted, goesLive, preview = true }: { target: { section: string } | "pricing"; drafted: boolean; goesLive: boolean; preview?: boolean }) {
  const { run, pending, Notice, clear } = useSave();
  const pricing = target === "pricing";
  // a new draft makes an earlier "Published" message out of date
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (drafted) clear(); }, [drafted]);
  const publish = () => run(() => pricing ? publishPricing() : publishContent([target.section]), "");
  const discard = () => {
    if (confirm("Throw away the unpublished changes? The live shop keeps what it shows now.")) {
      run(() => pricing ? discardPricingDraft() : discardContentDraft(target.section), "Changes thrown away.", () => location.reload());
    }
  };
  return (
    <section aria-label="Staging" className={`stamp mb-6 flex flex-wrap items-center gap-3 p-4 ${drafted ? "!bg-yellow-tint" : ""}`}>
      <DraftBadge drafted={drafted} />
      <p className="min-w-[16ch] flex-1 text-[15px] font-semibold">
        {drafted
          ? preview ? "Saved as a draft. Visitors still see the live version - preview it, then publish." : "Saved as a draft. Customers still get the live version until you publish."
          : goesLive ? "“Save and make live” puts a change on the website at once. “Save draft” keeps it for later."
          : HERE_ONLY}
      </p>
      {preview && <PreviewLink to={pricing ? "/#order" : "/"} />}
      {drafted && <>
        <button type="button" className="btn btn-pink btn-pop" disabled={pending} onClick={publish}><Upload size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Working…" : goesLive ? "Publish" : "Publish on v1"}</button>
        <button type="button" className="btn btn-outline" disabled={pending} onClick={discard}><RotateCcw size={16} strokeWidth={2.4} aria-hidden /> Discard changes</button>
      </>}
      <Notice />
    </section>
  );
}

/** Publishes every section with unpublished changes at once. */
export function PublishAll({ count, goesLive }: { count: number; goesLive: boolean }) {
  const { run, pending, Notice } = useSave();
  // keep the "Published" message after the button goes away
  if (!count) return <Notice />;
  return (
    <>
      <button type="button" className="btn btn-pink btn-pop" disabled={pending}
        onClick={() => { if (confirm(`Publish the changes in ${count} ${count === 1 ? "section" : "sections"}? ${goesLive ? "Visitors see them within half a minute, also on pages they already have open." : "The live website gets them when a superadmin sends them."}`)) run(() => publishContent(), ""); }}>
        <Upload size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Publishing… (the live website may take a minute to wake up)" : `Publish all${goesLive ? "" : " on v1"} (${count})`}
      </button>
      <Notice />
    </>
  );
}
