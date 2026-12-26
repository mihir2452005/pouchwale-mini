"use client";

import { Globe } from "lucide-react";
import { publishToLive } from "@/app/admin/actions";
import { useSave } from "./useSave";

/** The button that sends everything published here to the live website, with the saved drafts when there are any. */
export function PublishToLive({ changes, drafts, ready }: { changes: number; drafts: string[]; ready: boolean }) {
  const { run, pending, Notice } = useSave();
  const send = (withDrafts: boolean) => {
    const what = withDrafts ? `everything, including the saved changes in ${drafts.join(", ")},` : changes ? "the published changes" : "everything published here again";
    if (confirm(`Send ${what} to the live website? Visitors see it within half a minute, also on pages they already have open.`)) run(() => publishToLive(withDrafts), "");
  };
  const withDrafts = drafts.length > 0;
  return (
    <div className="grid gap-3">
      <button type="button" className="btn btn-pink btn-pop w-fit" disabled={pending || !ready} onClick={() => send(withDrafts)}>
        <Globe size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Sending… (the live website may take a minute to wake up)" : withDrafts ? "Publish the saved changes and send to live website" : "Send to live website"}
      </button>
      {withDrafts && changes > 0 && (
        <button type="button" className="btn btn-outline w-fit" disabled={pending || !ready} onClick={() => send(false)}>Send without the saved changes</button>
      )}
      <Notice />
    </div>
  );
}
