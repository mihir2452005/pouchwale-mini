"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { CircleAlert, Send } from "lucide-react";
import { CHAT_MAX, type ChatAnswer, type ChatView } from "@/lib/chat";
import { useHold, useKeep } from "@/store/keep";

const EVERY = 10_000;
/** asking counts as using the login, so it stops when nobody is there (as in components/admin/AutoRefresh.tsx) */
const AWAY_MS = 30 * 60_000;

const fmtTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export type ChatWords = {
  label: string; send: string; sending: string; empty: string; loading: string; you: string; closed: string;
  /** under the message box; empty: none */
  rules: string;
  loadFailed: string; sendFailed: string;
};

/**
 * The messages of one order and the box to write one, the same for the customer and the team. While it is on screen it
 * asks for new messages every 10 seconds, and reports what has been shown as read. `url` answers with { chat }.
 */
export default function ChatBox({ id, url, ask, send, words: w, onRead }: {
  /** the order, to keep a half-written message apart from others */
  id: string;
  url: string;
  /** sent along with every question */
  ask?: Record<string, unknown>;
  send: (text: string, key: string) => Promise<ChatAnswer>;
  words: ChatWords;
  /** the new messages have just been read */
  onRead?: () => void;
}) {
  const [chat, setChat] = useState<ChatView | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [away, setAway] = useState(false);
  const [sending, setSending] = useState(false);
  const [inView, setInView] = useState(false);
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const asking = useRef(false), active = useRef(0);
  // the same key until the message is through, so trying again after a lost answer never sends it twice
  const key = useRef<string | null>(null);
  const field = useId();
  useKeep(`chat-${id}`, () => text, setText);
  useHold(sending);

  const show = (next: ChatView) => {
    setAway(false);
    // an answer that started before a newer one must not take messages away again
    setChat(now => (next.messages && next.count >= (now?.count ?? 0) ? next : { ...next, messages: now?.messages ?? [], count: now?.count ?? 0 }));
  };
  const messages = chat?.messages ?? [];
  const newest = messages.at(-1)?.id ?? 0;

  const look = useEffectEvent(async () => {
    if (asking.current || document.visibilityState !== "visible" || Date.now() - active.current > AWAY_MS) return;
    asking.current = true;
    const read = inView ? newest : 0;
    try {
      const r = await fetch(url, {
        method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ask, read, have: chat?.count ?? 0 }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const next = ((await r.json()) as { chat: ChatView }).chat;
      if (read && chat?.unread && !next.unread) onRead?.();
      show(next);
    } catch {
      setAway(true);
    } finally {
      asking.current = false;
    }
  });

  useEffect(() => {
    active.current = Date.now();
    const here = () => { active.current = Date.now(); };
    const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    signs.forEach(s => document.addEventListener(s, here, { passive: true, capture: true }));
    const seen = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.3 });
    if (box.current) seen.observe(box.current);
    return () => { signs.forEach(s => document.removeEventListener(s, here, { capture: true })); seen.disconnect(); };
  }, []);

  // at once when the box comes on screen, or when messages were just shown (to report them as read), then every 10 seconds
  useEffect(() => {
    const again = () => void look();
    const now = setTimeout(again);
    if (!inView) return () => clearTimeout(now);
    const timer = setInterval(again, EVERY);
    document.addEventListener("visibilitychange", again);
    return () => { clearTimeout(now); clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [inView, newest]);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [newest]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const words = text.trim();
    if (!words || sending) return;
    setSending(true);
    setError("");
    key.current ??= crypto.randomUUID();
    try {
      const r = await send(words, key.current);
      if (!r.ok) return setError(r.error);
      key.current = null;
      setText("");
      show(r.chat);
    } catch {
      setError(w.sendFailed);
    } finally {
      setSending(false);
    }
  };

  return (
    <div ref={box} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div ref={list} role="log" aria-label={w.label} tabIndex={0} className="grid max-h-[420px] min-h-[120px] content-start gap-3 overflow-y-auto rounded-xl border-2 border-ink bg-white p-4">
        {!chat && !away && <p className="meta">{w.loading}</p>}
        {chat && !messages.length && <p className="meta">{w.empty}</p>}
        {messages.map(x => (
          <div key={x.id} className={`max-w-[85%] rounded-xl border-2 border-ink px-4 py-2.5 ${x.mine ? "justify-self-end bg-yellow-tint" : `justify-self-start ${x.fromCustomer ? "bg-white" : "bg-blue-tint"}`}`}>
            <p className="text-[13px] font-extrabold [overflow-wrap:anywhere]">{x.mine ? w.you : x.from} <time dateTime={x.at} className="inline-block min-[480px]:whitespace-nowrap font-semibold text-fg2">· {fmtTime(x.at)}</time></p>
            <p className="mt-1 whitespace-pre-line text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{x.text}</p>
          </div>
        ))}
      </div>
      {away && <p role="status" className="flex items-center gap-2 text-[14px] font-bold"><CircleAlert size={17} strokeWidth={2.4} className="shrink-0" aria-hidden /> {w.loadFailed}</p>}
      {chat && !chat.open ? <p className="text-[15px] font-bold">{w.closed}</p> : chat && (
        <form className="grid gap-3" onSubmit={submit}>
          <div>
            <label htmlFor={field} className="field-label">{w.label}</label>
            <textarea id={field} className="field min-h-[80px]" value={text} maxLength={CHAT_MAX} disabled={sending} aria-describedby={w.rules ? `${field}-rules` : undefined}
              onChange={e => { setText(e.target.value); key.current = null; }} />
            {w.rules && <span id={`${field}-rules`} className="meta mt-1 block">{w.rules}</span>}
          </div>
          <button className="btn btn-pink justify-self-start" disabled={sending || !text.trim()}><Send size={17} strokeWidth={2.4} aria-hidden /> {sending ? w.sending : w.send}</button>
          {error && <p role="alert" className="flex items-center gap-2 rounded-xl border-2 border-ink bg-pink-tint px-3 py-2 text-[14px] font-bold"><CircleAlert size={17} strokeWidth={2.4} className="shrink-0" aria-hidden /> {error}</p>}
        </form>
      )}
    </div>
  );
}
