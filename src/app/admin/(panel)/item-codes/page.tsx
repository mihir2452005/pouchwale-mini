import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { can, requireAdminPage } from "@/server/auth";
import { getItemCodeView } from "@/server/item-codes";
import { getCodeFormats } from "@/server/order-codes";
import { ItemCodeEditor, OrderCodeEditor } from "@/components/admin/ItemCodeEditor";
import { Card, PageHeader, Table, fmtDateTime } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Codes" };

export default async function ItemCodesPage() {
  const admin = await requireAdminPage("catalog.edit");
  await connection(); // fresh on every visit: the next number moves with every order
  const [{ format, recent }, codes] = await Promise.all([getItemCodeView(), getCodeFormats()]);
  const now = new Date().toISOString();
  const seesOrders = can(admin, "orders.view");
  return (
    <>
      <PageHeader eyebrow="Orders" title="Codes" intro="How order numbers, sample kit numbers and item codes look. Each one counts on by itself. A change is for new codes only: the ones already given stay as they are." />
      <div className="grid gap-8">
        <div className="grid gap-8 xl:grid-cols-2">
          <Card><h2 className="pw-h4 mb-2">Order number</h2><p className="meta mb-4">Every order gets one when the customer presses Pay, also when the payment is not finished.</p><OrderCodeEditor kind="order" initial={codes.order} now={now} /></Card>
          <Card><h2 className="pw-h4 mb-2">Sample kit number</h2><p className="meta mb-4">Every sample kit request gets one.</p><OrderCodeEditor kind="kit" initial={codes.kit} now={now} /></Card>
          <Card><h2 className="pw-h4 mb-2">Item code</h2><p className="meta mb-4">Every variant of an order gets its own when the customer approves its design.</p><ItemCodeEditor initial={format} now={now} /></Card>
        </div>
        <section className="min-w-0">
          <h2 className="pw-h4 mb-3">Latest item codes</h2>
          {recent.length ? (
            <Table head={["Item code", "Variant", "Order"]}>
              {recent.map(r => (
                <tr key={r.code}>
                  <td className="whitespace-nowrap font-extrabold">{r.code}</td><td>{r.label}</td>
                  <td className="whitespace-nowrap">{seesOrders ? <Link className="link-line font-bold" href={`/admin/orders/${r.order}`}>{r.order}</Link> : r.order}<span className="meta block">{fmtDateTime(r.at)}</span></td>
                </tr>
              ))}
            </Table>
          ) : <p className="meta">No item codes given yet. The first approved variant gets the first one.</p>}
        </section>
      </div>
    </>
  );
}
