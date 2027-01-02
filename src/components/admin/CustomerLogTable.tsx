import Link from "next/link";
import type { LogRow } from "@/server/customer-logs";
import { customerNo } from "@/lib/customer-no";
import { LOG_KINDS } from "@/lib/customer-logs";
import { Table, fmtDateTime } from "./ui";

/** The entries of Admin → Customer logs; on a customer's own page without the customer column. */
export function CustomerLogTable({ rows, seesOrders, oneCustomer = false }: { rows: LogRow[]; seesOrders: boolean; oneCustomer?: boolean }) {
  return (
    <Table head={["Date and time", ...(oneCustomer ? [] : ["Customer"]), "Type", "What happened", "Details", "Order"]}>
      {rows.map(r => (
        <tr key={r.key} className="hover:bg-yellow-tint">
          <td className="whitespace-nowrap tabular-nums">{fmtDateTime(r.at)}</td>
          {!oneCustomer && (
            <td className="min-w-[150px]">{r.customerId
              ? <Link href={`/admin/customers/${r.customerId}`} className="link-line font-extrabold">{r.name || "No name yet"}</Link>
              : "Not a customer yet"}
              <span className="meta block whitespace-nowrap">{[customerNo(r.customerNumber), r.mobile].filter(Boolean).join(" · ")}</span></td>
          )}
          <td className="whitespace-nowrap">{LOG_KINDS[r.kind]}</td>
          <td className="font-bold">{r.what}</td>
          <td className="max-w-[420px] break-words">{r.detail || "-"}</td>
          <td className="whitespace-nowrap">{r.orderCode ? (seesOrders ? <Link href={`/admin/orders/${r.orderCode}`} className="link-line font-bold">{r.orderCode}</Link> : r.orderCode) : "-"}</td>
        </tr>
      ))}
    </Table>
  );
}
