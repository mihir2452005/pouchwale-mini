"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import type { Result } from "@/app/admin/actions";

/**
 * Runs an admin Server Action, then refreshes the screen so it shows what the server saved.
 * The returned <Notice/> says what happened in words (never colour alone).
 */
export function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = <T extends object>(fn: () => Promise<Result<T>>, okText = "Saved.", after?: (r: { ok: true } & T) => void) => {
    setMsg(null);
    start(async () => {
      try {
        const r = await fn();
        // okText "" = show the message the action returned (e.g. what a provider said)
        if (r.ok) { setMsg({ ok: true, text: [okText || ((r as { message?: string }).message ?? "Done."), (r as { note?: string }).note].filter(Boolean).join(" ") }); after?.(r); router.refresh(); }
        else setMsg({ ok: false, text: r.error });
      } catch {
        setMsg({ ok: false, text: "Couldn’t reach the site. Check the connection and try again." });
      }
    });
  };

  const Notice = () => msg && (
    <p role={msg.ok ? "status" : "alert"} className={`flex items-center gap-2 rounded-xl border-2 border-ink px-3 py-2 text-[14px] font-bold ${msg.ok ? "bg-blue-tint" : "bg-pink-tint"}`}>
      {msg.ok ? <CircleCheck size={17} strokeWidth={2.6} aria-hidden /> : <CircleAlert size={17} strokeWidth={2.6} aria-hidden />}{msg.text}
    </p>
  );

  return { run, pending, Notice, clear: () => setMsg(null) };
}
