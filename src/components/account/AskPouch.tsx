"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { X } from "lucide-react";
import { sendChat } from "@/app/chat-actions";
import ChatBox from "@/components/chat/ChatBox";
import { useContent, useFill } from "@/content/SiteProvider";

export type AskOrder = { code: string; designer: string | null; unread: number; open: boolean };

/** A small stand-up pouch with a word on its front. */
export function PouchIcon({ word, className = "" }: { word: string; className?: string }) {
  return (
    <svg viewBox="0 0 72 88" aria-hidden className={className} fill="none" stroke="var(--pw-ink)" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
      <path d="M10 3H62V17l-3 3 3 3C61 44 64 62 67 79Q36 90 5 79C8 62 11 44 10 23l3-3-3-3Z" fill="var(--pw-yellow)" />
      <path d="M10 3H62V13H10Z" fill="var(--pw-pink)" />
      <path d="M9 72Q36 60 63 72" strokeWidth="1.8" strokeDasharray="3.5 3" />
      <text x="36" y="51" textAnchor="middle" stroke="none" fill="var(--pw-ink)" className="h-display" fontSize={Math.min(24, 66 / Math.max(word.length, 1))}>{word}</text>
    </svg>
  );
}

/**
 * Your orders: the pouch in the corner that opens the chat. Only for paid orders: the server lists no chat for any other
 * (src/server/chat.ts). `code` is the order whose chat is open, null while it is closed.
 */
export default function AskPouch({ orders, code, onOpen, onClose, onRead }: {
  orders: AskOrder[]; code: string | null; onOpen: (code: string) => void; onClose: () => void; onRead: () => void;
}) {
  const { account: t, messages: m } = useContent();
  const fill = useFill();
  const panel = useRef<HTMLElement>(null), pouch = useRef<HTMLButtonElement>(null), from = useRef<HTMLElement | null>(null);
  const now = orders.find(o => o.code === code);
  const shown = !!now;

  // the keyboard goes into the chat when it opens, and back to where it was when it closes
  const back = useEffectEvent(() => (from.current?.isConnected ? from.current : pouch.current)?.focus({ preventScroll: true }));
  useEffect(() => {
    if (!shown) return;
    from.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    panel.current?.focus({ preventScroll: true });
    return () => { setTimeout(back); };
  }, [shown]);

  if (!now) {
    const first = orders.find(o => o.unread) ?? orders.find(o => o.open);
    if (!first) return null;
    const unread = orders.reduce((n, o) => n + o.unread, 0);
    return (
      <button ref={pouch} type="button" onClick={() => onOpen(first.code)} aria-haspopup="dialog"
        aria-label={unread ? `${t.askOpen}. ${unread === 1 ? t.chatBadgeOne : fill(t.chatBadge, { n: unread })}` : t.askOpen}
        className="ask-pouch fixed bottom-[max(16px,env(safe-area-inset-bottom))] right-4 z-40 w-[72px] sm:right-6 sm:w-[88px]">
        <PouchIcon word={t.askWord} className="block w-full" />
        {unread > 0 && <span aria-hidden className="absolute -right-1.5 -top-1.5 grid h-7 min-w-7 place-items-center rounded-full border-2 border-ink bg-pink px-1.5 text-[13px] font-extrabold text-white tabular-nums">{unread}</span>}
      </button>
    );
  }

  return (
    <section ref={panel} role="dialog" aria-labelledby="ask-title" tabIndex={-1} onKeyDown={e => { if (e.key === "Escape") onClose(); }}
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex max-h-[calc(100dvh-104px)] flex-col overflow-hidden rounded-[20px] border-[3px] border-ink bg-white shadow-pw-lg outline-none sm:left-auto sm:right-6 sm:w-[420px]">
      <div className="flex items-center gap-3 border-b-2 border-ink bg-yellow px-4 py-3">
        <PouchIcon word={t.askWord} className="w-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 id="ask-title" className="text-[18px] font-extrabold leading-tight">{now.designer ? t.chatTitle : t.askTitle}</h2>
          <p className="text-[13px] font-bold">{fill(t.askAbout, { order: now.code })}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t.askClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-ink bg-white transition-colors hover:bg-yellow-tint">
          <X size={18} strokeWidth={2.8} aria-hidden />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-4 max-sm:p-3 [&_[role=log]]:max-h-[calc(44*var(--svh))] max-sm:[&_[role=log]]:max-h-[calc(38*var(--svh))] max-sm:[&_[role=log]]:min-h-[84px] max-sm:[&_textarea]:!h-[60px] max-sm:[&_textarea]:!min-h-0">
        {orders.length > 1 && (
          <label className="mb-3 block"><span className="field-label">{t.askChoose}</span>
            <select className="field" value={now.code} onChange={e => onOpen(e.target.value)}>
              {orders.map(o => <option key={o.code} value={o.code}>{o.code}{o.unread ? ` (${o.unread === 1 ? t.chatBadgeOne : fill(t.chatBadge, { n: o.unread })})` : ""}</option>)}
            </select>
          </label>
        )}
        <p className="mb-3 text-[14px] font-semibold leading-[1.5]">{now.designer ? fill(t.chatLead, { name: now.designer }) : t.chatLeadNoName}</p>
        <ChatBox key={now.code} id={now.code} url="/api/v1/chat" ask={{ code: now.code }} send={(text, key) => sendChat({ code: now.code, text, key })} onRead={onRead}
          helper={{ hello: fill(t.askHello), from: t.askFrom, auto: t.askAuto, title: t.askCommon, questions: t.askQuestions.map(q => ({ question: fill(q.question), answer: fill(q.answer) })) }}
          words={{
            label: t.chatLabel, send: t.chatSend, sending: t.chatSending, empty: t.chatEmpty, loading: t.chatLoading, you: t.chatYou, closed: t.chatClosedNote,
            rules: t.chatRules, loadFailed: m.chatLoadFailed, sendFailed: m.chatFailed,
          }} />
      </div>
    </section>
  );
}
