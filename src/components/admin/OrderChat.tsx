"use client";

import { useRouter } from "next/navigation";
import { sendOrderChat } from "@/app/admin/actions";
import ChatBox from "@/components/chat/ChatBox";

/** The chat with the customer on an order's artwork, for its designer and the artwork manager. */
export default function OrderChat({ orderId }: { orderId: string }) {
  const router = useRouter();
  return (
    <ChatBox id={orderId} url={`/api/v1/admin/chat/${orderId}`} send={(text, key) => sendOrderChat(orderId, text, key)} onRead={() => router.refresh()}
      words={{
        label: "Your message", send: "Send message", sending: "Sending…", empty: "No messages yet.", loading: "Loading the messages…", you: "You",
        closed: "This chat is closed because the order is dispatched or cancelled. You can still read it.",
        rules: "The customer sees your first name. They approve the design in the artwork box, not here.",
        loadFailed: "The messages can’t be loaded right now. This box keeps trying.", sendFailed: "Not sent. Your message is still in the box: check the connection and try again.",
      }} />
  );
}
