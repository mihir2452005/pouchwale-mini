import { firstName } from "@/lib/chat";
import type { Admin } from "@/server/auth";
import { designerOf, hasChat, worksOn } from "@/server/designers";
import OrderChat from "./OrderChat";
import { Card } from "./ui";

/** "Talk to the customer", for the order's designer and the artwork manager; nothing before the customer writes or a designer is chosen. */
export async function OrderChatCard({ orderId, admin }: { orderId: string; admin: Admin }) {
  if (!(await worksOn(admin, orderId)) || !(await hasChat(orderId))) return null;
  const designer = await designerOf(orderId);
  return (
    <Card className="self-start">
      <h2 className="pw-h4">Talk to the customer</h2>
      <p className="meta mb-4 mt-2">{designer?.id === admin.id ? "The customer sees this chat in Your orders." : designer ? `The chat between ${firstName(designer.name)} and the customer. You can read it and answer too.` : "This order has no designer yet, so answer the customer here. A designer you choose later sees these messages too."}</p>
      <OrderChat orderId={orderId} />
    </Card>
  );
}
