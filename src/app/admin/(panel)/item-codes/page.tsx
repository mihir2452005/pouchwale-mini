import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { can, requireAdminPage } from "@/server/auth";
import { getItemCodeView } from "@/server/item-codes";
import { ItemCodeEditor } from "@/components/admin/ItemCodeEditor";
import { Card, PageHeader, Table, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Item codes" };

export default async function ItemCodesPage() {
  const admin = await requireAdminPage("catalog.edit");
  await connection(); // fresh on every visit: the next number moves with every order
  const { format, recent } = await getItemCodeView();
  const seesOrders = can(admin, "orders.view");
  return (
    <>
      <PageHeader eyebrow="Orders" title="Item codes" intro="Every variant of an order gets its own item code when the customer approves its design. The number counts on from order to order and never starts again." />
      <div className="grid gap-8">
        <Card className="max-w-[760px]"><h2 className="pw-h4 mb-4">Format</h2><ItemCodeEditor initial={format} now={new Date().toISOString()} /></Card>
        <section className="min-w-0">
          <h2 className="pw-h4 mb-3">Latest codes</h2>
          {recent.length ? (
            <Table head={["Item code", "Variant", "Order"]}>
              {recent.map(r => (
                <tr key={r.code}>
                  <td className="whitespace-nowrap font-extrabold">{r.code}</td><td>{r.label}</td>
                  <td className="whitespace-nowrap">{seesOrders ? <Link className="link-line font-bold" href={`/admin/orders/${r.order}`}>{r.order}</Link> : r.order}<span className="meta block">{fmtDateTime(r.at)}</span></td>
                </tr>
              ))}
            </Table>
          ) : <p className="meta">No codes given yet. The first approved variant gets the first one.</p>}
        </section>
      </div>
    </>
  );
}
