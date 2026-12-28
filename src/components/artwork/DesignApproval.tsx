"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Maximize2, Minimize2, Send } from "lucide-react";
import { useContent, useFill } from "@/content/SiteProvider";
import { useHold } from "@/store/keep";
import { approveDesign, askDesignChange, getProofPage } from "@/app/artwork-actions";
import type { ArtworkState } from "@/server/artwork";

type Proof = { version: number; pages: number };
// what was typed survives the card being drawn again (approving one variant refreshes the whole order)
const drafts = new Map<string, string>();

/** The pages of our print design, loaded one after the other. */
export function DesignPages({ code, pass, slot, proof }: { code: string; pass?: string; slot: number; proof: Proof }) {
  const { artwork: t, messages: m } = useContent();
  const fill = useFill();
  const [pages, setPages] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [large, setLarge] = useState(false);

  useEffect(() => {
    let gone = false;
    (async () => {
      const got: string[] = [];
      for (let page = 0; page < proof.pages && !gone; page++) {
        const r = await getProofPage({ code, pass, slot, page }).catch(() => null);
        if (gone) return;
        if (!r?.ok) return setError(r?.error ?? m.proofFailed);
        if (r.version !== proof.version) return setError(m.proofChanged);
        got.push(r.image);
        setPages([...got]);
      }
    })();
    return () => { gone = true; };
  }, [code, pass, slot, proof.pages, proof.version, m.proofFailed, m.proofChanged]);

  return (
    <div className="mt-4 grid gap-3">
      <div className={`grid gap-4 ${proof.pages > 1 && !large ? "md:grid-cols-2" : ""}`}>
        {pages.map((src, i) => (
          <div key={i} className={`rounded-xl border-2 border-ink bg-white p-2 ${large ? "max-h-[80vh] overflow-auto" : ""}`} tabIndex={large ? 0 : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a private picture sent with the page, nothing for next/image to optimise */}
            <img src={src} alt={fill(t.proofAlt, { n: i + 1, total: proof.pages })} className={large ? "block max-w-none" : "mx-auto block max-h-[460px] w-auto max-w-full object-contain"} />
          </div>
        ))}
      </div>
      {error ? <Problem text={error} /> : pages.length < proof.pages && <p className="meta" role="status">{t.proofLoading}</p>}
      {pages.length > 0 && (
        <button type="button" className="btn btn-outline justify-self-start !py-2 text-[14px]" onClick={() => setLarge(v => !v)}>
          {large ? <Minimize2 size={15} strokeWidth={2.4} aria-hidden /> : <Maximize2 size={15} strokeWidth={2.4} aria-hidden />} {large ? t.proofSmaller : t.proofLarger}
        </button>
      )}
    </div>
  );
}

const Problem = ({ text }: { text: string }) => (
  <p role="alert" className="flex items-start gap-2 text-[15px] font-bold"><CircleAlert aria-hidden size={18} strokeWidth={2.6} className="mt-0.5 shrink-0 text-pink-shade" />{text}</p>
);

/** Our print design of one variant: the customer ticks the box and approves it, or writes what to change. */
export default function DesignApproval({ code, pass, slot, proof, onDone }: { code: string; pass?: string; slot: number; proof: Proof; onDone: (s: ArtworkState) => void }) {
  const { artwork: t, forms: fm } = useContent();
  const router = useRouter();
  const draft = `${code}/${slot}/${proof.version}`;
  const [agreed, setAgreed] = useState(false);
  const [note, setNoteState] = useState(() => drafts.get(draft) ?? "");
  const [busy, setBusy] = useState<"approve" | "change" | null>(null);
  const [error, setError] = useState("");
  const setNote = (v: string) => { drafts.set(draft, v); setNoteState(v); };
  useHold(busy !== null || note.trim().length > 0);

  const answer = async (kind: "approve" | "change") => {
    setBusy(kind); setError("");
    const v = { code, pass, slot, version: proof.version };
    const r = await (kind === "approve" ? approveDesign({ ...v, agreed }) : askDesignChange({ ...v, note })).catch(() => null);
    setBusy(null);
    if (!r?.ok) return setError(r?.error ?? fm.offline);
    drafts.delete(draft);
    onDone(r.state);
    router.refresh(); // the tracker above follows
  };

  return (
    <div>
      <DesignPages code={code} pass={pass} slot={slot} proof={proof} />
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border-2 border-ink bg-yellow-tint p-4">
          <label className="flex cursor-pointer items-start gap-3 text-[16px] font-bold leading-[1.45]">
            <input type="checkbox" checked={agreed} disabled={busy !== null} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]" />
            {t.approveCheck}
          </label>
          <button type="button" className="btn btn-pink btn-pop mt-4" disabled={!agreed || busy !== null} onClick={() => answer("approve")}>
            <CircleCheck size={17} strokeWidth={2.4} aria-hidden /> {busy === "approve" ? t.approving : t.approveButton}
          </button>
        </div>
        <div className="rounded-xl border-2 border-ink bg-white p-4">
          <label htmlFor={`change-${code}-${slot}`} className="text-[16px] font-bold">{t.changeAsk}</label>
          <textarea id={`change-${code}-${slot}`} value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} disabled={busy !== null}
            aria-describedby={`change-hint-${code}-${slot}`} className="field mt-2 w-full" />
          <p id={`change-hint-${code}-${slot}`} className="meta mt-1 text-[13px]">{t.changeHint}</p>
          <button type="button" className="btn btn-outline mt-3" disabled={note.trim().length < 3 || busy !== null} onClick={() => answer("change")}>
            <Send size={16} strokeWidth={2.4} aria-hidden /> {t.changeSend}
          </button>
        </div>
      </div>
      {error && <div className="mt-4"><Problem text={error} /></div>}
    </div>
  );
}
