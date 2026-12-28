import { rupees, type TaxLine, type Totals } from "@/lib/invoice";

/** The tax on each line and the totals, as they stand on the invoice. */
export function InvoiceLines({ lines, totals: t, credit = false }: { lines: TaxLine[]; totals: Totals; credit?: boolean }) {
  const inState = t.igst === 0;
  const sum = (k: string, v: number) => <div className="flex justify-between gap-6 py-1"><dt className="font-semibold text-fg2">{k}</dt><dd className="font-bold tabular-nums">{rupees(v)}</dd></div>;
  return (
    <>
      <div className="mt-6 overflow-x-auto rounded-xl border-2 border-ink">
        <table className="w-full min-w-[720px] text-left text-[15px] [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:px-3 [&_th]:py-2 [&_th]:text-[13px]">
          <thead className="border-b-2 border-ink bg-yellow"><tr><th scope="col">Description</th><th scope="col">HSN</th><th scope="col" className="text-right">Quantity</th><th scope="col" className="text-right">Taxable value</th>{inState ? <><th scope="col" className="text-right">CGST</th><th scope="col" className="text-right">SGST</th></> : <th scope="col" className="text-right">IGST</th>}</tr></thead>
          <tbody className="[&>tr+tr]:border-t [&>tr+tr]:border-ink/20">{lines.map((l, i) => (
            <tr key={i}><td className="whitespace-pre-line font-bold">{l.description}</td><td>{l.hsn}</td><td className="text-right tabular-nums">{l.qty ? `${l.qty.toLocaleString("en-IN")} ${l.unit}` : "-"}</td><td className="text-right tabular-nums">{rupees(l.taxable)}</td>
              {inState ? <>{[l.cgst, l.sgst].map((v, k) => <td key={k} className="text-right tabular-nums">{rupees(v)}<span className="meta block">{l.rate / 2}%</span></td>)}</> : <td className="text-right tabular-nums">{rupees(l.igst)}<span className="meta block">{l.rate}%</span></td>}</tr>
          ))}</tbody>
        </table>
      </div>
      <dl className="ml-auto mt-4 max-w-[340px] text-[15px]">
        {sum("Taxable value", t.taxable)}{inState ? <>{sum("CGST", t.cgst)}{sum("SGST", t.sgst)}</> : sum("IGST", t.igst)}{t.roundOff !== 0 && sum("Round off", t.roundOff)}
        <div className="mt-1 flex justify-between gap-6 border-t-2 border-ink pt-2 text-[18px] font-extrabold"><dt>{credit ? "Total credited" : "Total"}</dt><dd className="tabular-nums">{rupees(t.total)}</dd></div>
      </dl>
    </>
  );
}
