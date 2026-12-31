import type { ReactNode } from "react";
import { Printer, TriangleAlert } from "lucide-react";
import { STAGE_LABEL, isStage, layerText, totalMicron } from "@/lib/production";
import type { JobView } from "@/server/production";
import { ViewDesign } from "./JobActions";
import { fmtDateTime } from "./ui";

const isPast = (d: Date) => Date.now() > d.getTime();
const Fact = ({ k, children }: { k: string; children: ReactNode }) => <div className="min-w-0"><dt className="field-label !mb-1">{k}</dt><dd className="break-words font-bold">{children}</dd></div>;

/** One production order as the team sees it: codes, what to make, layers, the approved design and what is done. No prices; the address and phone number only with `address` (Dispatch). */
export function JobCard({ job: v, children, address = false }: { job: JobView; children?: ReactNode; address?: boolean }) {
  const total = totalMicron(v.layers);
  const done = v.steps.filter((s, i) => !s.undone && !v.steps.slice(i + 1).some(x => x.stage === s.stage && x.undone));
  const doneAt = (stage: string) => done.findLast(s => s.stage === stage)?.at;
  // only a change Dispatch could have missed: made after the job arrived there
  const moved = v.order.addressChangedAt, left = doneAt("dispatch"), arrived = doneAt("pouching");
  const missed = moved && (left ? moved > left : arrived && moved > arrived) ? moved : null;
  return (
    <section className="stamp p-5 md:p-6" aria-label={`${v.code}, PO ${v.po}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="pw-h3">{v.code}</h2>
          <p className="mt-1 font-bold">PO {v.po} · {v.label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {v.stage && v.stage !== "done" && (v.order.timerStopped ? <span className="chip !bg-white">Timer stopped</span> : v.order.dueAt && isPast(v.order.dueAt) && <span className="chip !bg-pink !text-white">Late</span>)}
          {v.stage && <span className="chip !bg-yellow">{STAGE_LABEL[v.stage]}</span>}
          <a className="btn btn-outline !px-3 !py-1.5 text-[13px]" href={`/api/v1/admin/job-bag/${v.id}`} target="_blank" rel="noreferrer"><Printer size={15} strokeWidth={2.4} aria-hidden /> Production order PDF</a>
        </div>
      </div>
      {v.order.refunded && v.stage !== "done" && (
        <p role="alert" className="mt-5 flex items-start gap-2 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold"><TriangleAlert size={19} strokeWidth={2.4} className="mt-0.5 shrink-0" aria-hidden />
          This order was refunded in full. Stop working on it and ask the office.</p>
      )}
      <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 md:grid-cols-3 xl:grid-cols-4">
        <Fact k="Order">{v.order.code}{v.variants > 1 && <span className="meta block">Variant {v.slot} of {v.variants}</span>}</Fact>
        <Fact k="Customer">{v.order.name}</Fact>
        <Fact k="Pouches">{v.pouches.toLocaleString("en-IN")}</Fact>
        <Fact k="Size">{v.dims ?? "-"}</Fact>
        <Fact k="Dispatch by">{v.order.dueAt ? fmtDateTime(v.order.dueAt).split(",")[0] : "After all variants are approved"}</Fact>
        {v.layers.map((l, i) => <Fact key={i} k={`Layer ${i + 1}`}>{layerText(l)}</Fact>)}
      </dl>
      {total > 0 && <p className="meta mt-2">{total} micron in all</p>}
      {address && <p className="mt-4 rounded-xl border-2 border-ink bg-yellow-tint px-4 py-3"><span className="font-extrabold">Send to:</span> {v.order.name}, {v.order.address}. <span className="font-extrabold">Phone:</span> <a className="underline" href={`tel:+91${v.order.mobile}`}>{v.order.mobile}</a></p>}
      {address && missed && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px] font-bold"><TriangleAlert size={19} strokeWidth={2.4} className="mt-0.5 shrink-0" aria-hidden />
          The delivery address was changed on {fmtDateTime(missed)}{left ? ", after this parcel left. Ask the office what to do." : ". Check that the parcel has the new one."}</p>
      )}
      {v.files.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{v.files.map(f => <ViewDesign key={f.id} file={f} />)}</div>}
      {done.length > 0 && (
        <ul className="meta mt-4 grid gap-1">{done.map((s, i) => <li key={i}>{isStage(s.stage) ? STAGE_LABEL[s.stage] : s.stage} done {fmtDateTime(s.at)}{s.by ? ` by ${s.by}` : ""}{s.note ? `: ${s.note}` : ""}</li>)}</ul>
      )}
      {children}
    </section>
  );
}
