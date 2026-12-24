import { draftMode } from "next/headers";
import Link from "next/link";
import { Eye } from "lucide-react";
import { exitPreview } from "@/app/preview-actions";

/** Shown only in an admin's preview (draft mode): says the page has unpublished changes and offers the way out. */
export default async function PreviewBanner() {
  if (!(await draftMode()).isEnabled) return null;
  return (
    <div role="region" aria-label="Preview"
      className="fixed bottom-4 left-1/2 z-[200] flex w-[min(94vw,640px)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-2xl border-2 border-ink bg-ink px-4 py-3 text-white shadow-[4px_4px_0_0_var(--color-pink)]">
      <p className="flex items-center gap-2 text-[14px] font-extrabold uppercase tracking-[0.04em]">
        <Eye size={18} strokeWidth={2.6} aria-hidden className="text-yellow" /> Preview - not live yet
      </p>
      <span className="text-[14px] font-semibold text-white/80">Only you see unpublished changes.</span>
      <span className="flex gap-2">
        <Link href="/admin/content" className="rounded-full border-2 border-white bg-yellow px-3 py-1 text-[13px] font-extrabold uppercase text-ink hover:bg-yellow-shade">Publish</Link>
        <form action={exitPreview}>
          <button className="rounded-full border-2 border-white px-3 py-1 text-[13px] font-extrabold uppercase hover:bg-white hover:text-ink">Exit preview</button>
        </form>
      </span>
    </div>
  );
}
