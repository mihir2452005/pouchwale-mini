import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/server/auth";
import { invoiceStates } from "@/server/invoices";
import { cancelledAtStage, listStage } from "@/server/production";
import { STAGES, STAGE_LABEL, isStage, nextStage, stagePerm } from "@/lib/production";
import { JobCard } from "@/components/admin/JobCard";
import { DispatchInvoice, ParcelAwb, StageDone, StageUndo } from "@/components/admin/JobActions";
import { Empty, PageHeader, Pager, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Production" };
const LIMIT = 20;

/** One stage of production: only the jobs that are done in the stage before it. */
export default async function StagePage({ params, searchParams }: { params: Promise<{ stage: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { stage } = await params;
  if (!isStage(stage)) notFound();
  await requireAdminPage(stagePerm(stage));
  const { get, offset } = await readParams(searchParams);
  const tab = get("tab") === "done" ? "done" : "todo";
  const q = get("q")?.trim().slice(0, 100) || undefined;
  const [{ jobs, counts }, cancelled] = await Promise.all([listStage(stage, { tab, q, limit: LIMIT, offset }), tab === "todo" ? cancelledAtStage(stage) : []]);
  const invoices = stage === "dispatch" ? await invoiceStates(jobs.map(v => v.order.id)) : null;
  const base = (t: string) => { const p = new URLSearchParams({ tab: t }); if (q) p.set("q", q); return p; };
  const before = STAGES[STAGES.indexOf(stage) - 1];
  const TABS = { todo: "To do", done: "Done" } as const;
  return (
    <>
      <PageHeader eyebrow="Production" title={STAGE_LABEL[stage]}
        intro={before ? `Jobs appear here once they are done in ${STAGE_LABEL[before]}. The nearest dispatch date comes first.` : "Jobs appear here as soon as the customer approves the design. The nearest dispatch date comes first."} />
      <form role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value={tab} />
        <label className="min-w-[220px] flex-1"><span className="field-label">Search</span><input name="q" defaultValue={q} className="field" placeholder="Item code, PO number, order number or name" /></label>
        <button className="btn btn-ink">Apply</button>
      </form>
      <nav aria-label="Jobs" className="mb-5 flex flex-wrap gap-2 text-[14px] font-bold">
        {(["todo", "done"] as const).map(t => (
          <Link key={t} href={`?${base(t)}`} aria-current={t === tab ? "page" : undefined}
            className={`rounded-full border-2 border-ink px-4 py-1.5 ${t === tab ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{TABS[t]} ({counts[t]})</Link>
        ))}
      </nav>
      {cancelled.length > 0 && (
        <div role="alert" className="mb-6 rounded-xl border-2 border-ink bg-pink-tint px-4 py-3 text-[15px]">
          <p className="font-extrabold">Cancelled: stop making {cancelled.length === 1 ? "this job" : "these jobs"}</p>
          <ul className="mt-1 list-disc pl-6">{cancelled.map(v => <li key={v.id}>{v.code}, PO {v.po}, order {v.order.code}, {v.order.name}</li>)}</ul>
          <p className="meta mt-1">Shown for 7 days after the order was cancelled.</p>
        </div>
      )}
      {jobs.length ? (
        <div className="grid gap-6">
          {jobs.map(v => (
            <JobCard key={v.id} job={v} address={stage === "dispatch"}>
              {invoices && <DispatchInvoice inv={invoices.get(v.order.id) ?? null} left={tab === "done"} addressChangedAt={v.order.addressChangedAt} />}
              {tab === "todo" ? !v.order.refunded && <StageDone jobId={v.id} stage={stage} code={v.code!} courier={v.order.courier ?? ""} awb={v.order.awb ?? ""} parcel={stage === "dispatch" ? v.order.parcel : undefined} />
                : v.stage === nextStage(stage) && !["dispatched", "delivered"].includes(v.order.status) && <StageUndo jobId={v.id} stage={stage} code={v.code!} />}
              {stage === "dispatch" && v.stage === "done" && !["delivered", "cancelled"].includes(v.order.status) && <ParcelAwb jobId={v.id} courier={v.order.courier ?? ""} awb={v.order.awb ?? ""} parcels={v.variants > 1} />}
            </JobCard>
          ))}
        </div>
      ) : <Empty title={q ? "No jobs match" : tab === "todo" ? "Nothing to do" : "Nothing done yet"} body={q ? "Try another code, PO number, order number or name." : undefined} />}
      <Pager total={counts[tab]} limit={LIMIT} offset={offset} base={base(tab)} />
    </>
  );
}
