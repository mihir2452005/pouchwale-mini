/** The chat between a customer and the designer of their order: what both screens and the server share. */

export const CHAT_MAX = 1000;
/** The chat opens with the verified payment (server/chat.ts) and closes when the order leaves or is cancelled; it can still be read. */
export const chatOpen = (status: string) => !["dispatched", "delivered", "cancelled"].includes(status);

export type ChatMessage = { id: number; mine: boolean; fromCustomer: boolean; from: string; text: string; at: string };
export type ChatView = {
  open: boolean;
  /** first name; null: nobody at the moment */
  designer: string | null;
  /** how many messages there are, and the messages themselves unless the caller said it has that many */
  count: number;
  messages: ChatMessage[] | null;
  /** still unread by the reader, after what they just reported as read */
  unread: number;
};
export type ChatAnswer = { ok: true; chat: ChatView } | { ok: false; error: string };

export const firstName = (name: string) => name.trim().split(/\s+/)[0];
