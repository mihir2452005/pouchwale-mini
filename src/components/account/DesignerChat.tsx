"use client";

import { sendChat } from "@/app/chat-actions";
import ChatBox from "@/components/chat/ChatBox";
import { useContent, useFill } from "@/content/SiteProvider";

/** Your orders: the customer's chat with the designer of one order. Shown once a designer is chosen. */
export default function DesignerChat({ code, designer }: { code: string; designer: string | null }) {
  const { account: t, messages: m } = useContent();
  const fill = useFill();
  return (
    <section aria-labelledby={`chat-${code}`} className="stamp p-6 md:p-8">
      <h3 id={`chat-${code}`} className="pw-h3">{t.chatTitle}</h3>
      <p className="mb-5 mt-2 max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{designer ? fill(t.chatLead, { name: designer }) : t.chatLeadNoName}</p>
      <ChatBox id={code} url="/api/v1/chat" ask={{ code }} send={(text, key) => sendChat({ code, text, key })}
        words={{
          label: t.chatLabel, send: t.chatSend, sending: t.chatSending, empty: t.chatEmpty, loading: t.chatLoading, you: t.chatYou, closed: t.chatClosedNote,
          rules: t.chatRules, loadFailed: m.chatLoadFailed, sendFailed: m.chatFailed,
        }} />
    </section>
  );
}
