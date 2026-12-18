"use client";

import { Globe } from "lucide-react";
import { publishToLive } from "@/app/admin/actions";
import { useSave } from "./useSave";

/** The one button that sends what this replica has published to the live website. */
export function PublishToLive({ changes, ready }: { changes: number; ready: boolean }) {
  const { run, pending, Notice } = useSave();
  const send = () => {
    const what = changes ? "the published changes" : "everything published here again";
    if (confirm(`Send ${what} to the live website? Visitors see it from their next page load.`)) run(() => publishToLive(), "");
  };
  return (
    <div className="grid gap-3">
      <button type="button" className="btn btn-pink btn-pop w-fit" disabled={pending || !ready} onClick={send}>
        <Globe size={16} strokeWidth={2.4} aria-hidden /> {pending ? "Sending… (the live website may take a minute to wake up)" : "Send to live website"}
      </button>
      <Notice />
    </div>
  );
}
