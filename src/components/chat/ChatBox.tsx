"use client";

import { Fragment, useEffect, useEffectEvent, useId, useRef, useState } from "react";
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

/** Our first message and the common questions, answered on the customer's screen: nothing is sent and nobody is told. */
export type ChatHelper = { hello: string; from: string; auto: string; title: string; questions: { question: string; answer: string }[] };
/** `after`: the newest message when it was asked, so it stays in its place between the messages */
type Answered = { question: string; answer: string; after: number; at: string };

/**
 * The messages of one order and the box to write one, the same for the customer and the team. While it is on screen it
 * asks for new messages every 10 seconds, and reports what has been shown as read. `url` answers with { chat }.
 */
export default function ChatBox({ id, url, ask, send, words: w, helper, onRead }: {
  /** the order, to keep a half-written message apart from others */
  id: string;
  url: string;
  /** sent along with every question */
  ask?: Record<string, unknown>;
  send: (text: string, key: string) => Promise<ChatAnswer>;
  words: ChatWords;
  /** the customer's side only */
  helper?: ChatHelper;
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
  const [answered, setAnswered] = useState<Answered[]>([]);
  useKeep(`chat-answers-${id}`, () => answered, setAnswered);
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

  // the newest message, or the question just asked with its answer, comes to the top; the common questions follow below it
  useEffect(() => {
    const el = list.current, last = el?.querySelector<HTMLElement>("[data-newest]");
    if (!el) return;
    el.scrollTo({ top: last ? el.scrollTop + last.getBoundingClientRect().top - el.getBoundingClientRect().top - 12 : 0 });
  }, [newest, answered.length]);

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

  const answers = (after: number) => answered.map((x, i) => x.after === after && (
    <Fragment key={`answer-${i}`}>
      <Bubble side="mine" from={w.you} at={x.at} newest={i === answered.length - 1 && after === newest}>{x.question}</Bubble>
      <Bubble side="theirs" from={helper?.from ?? ""} note={helper?.auto}>{x.answer}</Bubble>
    </Fragment>
  ));

  return (
    <div ref={box} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div ref={list} role="log" aria-label={w.label} tabIndex={0} className="grid max-h-[420px] min-h-[120px] content-start gap-3 overflow-y-auto rounded-xl border-2 border-ink bg-white p-4">
        {!chat && !away && <p className="meta">{w.loading}</p>}
        {chat && !messages.length && !(helper && chat.open) && <p className="meta">{w.empty}</p>}
        {helper?.hello && chat?.open && <Bubble side="theirs" from={helper.from}>{helper.hello}</Bubble>}
        {answers(0)}
        {messages.map(x => (
          <Fragment key={x.id}>
            <Bubble side={x.mine ? "mine" : x.fromCustomer ? "customer" : "theirs"} from={x.mine ? w.you : x.from} at={x.at} newest={x.id === newest && answered.at(-1)?.after !== newest}>{x.text}</Bubble>
            {answers(x.id)}
          </Fragment>
        ))}
        {helper && chat?.open && helper.questions.length > 0 && (
          <div role="group" aria-label={helper.title}>
            <p className="meta mb-2 font-bold">{helper.title}</p>
            <div className="flex flex-wrap gap-2">
              {helper.questions.map(q => (
                <button key={q.question} type="button" onClick={() => setAnswered(a => [...a, { ...q, after: newest, at: new Date().toISOString() }])}
                  className="min-h-11 rounded-[22px] border-2 border-ink bg-white px-4 py-2 text-left text-[14px] font-bold leading-[1.3] transition-colors hover:bg-yellow-tint">{q.question}</button>
              ))}
            </div>
          </div>
        )}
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

function Bubble({ side, from, at, note, newest, children }: { side: "mine" | "customer" | "theirs"; from: string; at?: string; note?: string; newest?: boolean; children: string }) {
  return (
    <div data-newest={newest || undefined} className={`max-w-[85%] rounded-xl border-2 border-ink px-4 py-2.5 ${side === "mine" ? "justify-self-end bg-yellow-tint" : `justify-self-start ${side === "customer" ? "bg-white" : "bg-blue-tint"}`}`}>
      <p className="text-[13px] font-extrabold [overflow-wrap:anywhere]">{from}
        {at && <> <time dateTime={at} className="inline-block min-[480px]:whitespace-nowrap font-semibold text-fg2">· {fmtTime(at)}</time></>}
        {note && <span className="font-semibold text-fg2"> · {note}</span>}
      </p>
      <p className="mt-1 whitespace-pre-line text-[15px] leading-[1.5] [overflow-wrap:anywhere]">{children}</p>
    </div>
  );
}
