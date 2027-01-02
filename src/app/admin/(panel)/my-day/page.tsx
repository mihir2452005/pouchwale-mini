import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { myDay, type Waiting, type Work } from "@/server/my-day";
import { WORK } from "@/lib/my-day";
import { Empty, PageHeader, Table } from "@/components/admin/ui";
import { TargetsEditor } from "@/components/admin/TargetsEditor";

export const metadata: Metadata = { title: "My day" };
const n = (v: number) => v.toLocaleString("en-IN");
/** more kinds of work than this are shown as one table */
const CARDS = 3;

function Box({ label, value, note, tint = "bg-white", children }: { label: string; value: string; note?: string; tint?: string; children?: React.ReactNode }) {
  return (
    <div className={`min-w-0 rounded-xl border-2 border-ink px-4 py-3 ${tint}`}>
      <dt className="text-[15px] font-bold">{label}</dt>
      <dd className="mt-0.5"><span className="block text-[32px] font-extrabold leading-[1.15] tabular-nums">{value}</span>{children}{note && <span className="mt-1 block text-[14px] font-semibold">{note}</span>}</dd>
    </div>
  );
}

function Bar({ done, target }: { done: number; target: number }) {
  return <span aria-hidden className="mt-1 block h-2.5 overflow-hidden rounded-full border border-ink bg-white"><span className="block h-full bg-pink" style={{ width: `${Math.min(100, (done / target) * 100)}%` }} /></span>;
}
const toGo = (done: number, target: number) => (done >= target ? "Target reached" : `${n(target - done)} to go`);

function WaitingList({ items }: { items: Waiting[] }) {
  return (
    <ul className="divide-y-2 divide-ink/10">
      {items.map((x, i) => (
        <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
          <span className="min-w-0 [overflow-wrap:anywhere]"><Link href={x.href} className="link-line font-extrabold">{x.title}</Link> <span className="text-[15px] font-semibold text-fg2">{x.text}</span></span>
          {x.late && <span className="chip !bg-pink whitespace-nowrap !text-white">{x.late}</span>}
        </li>
      ))}
    </ul>
  );
}

/** One kind of work, for the person who does it. */
function WorkCard({ w, working }: { w: Work; working: boolean }) {
  const { label, one, many, href, late } = WORK[w.id], shared = w.done > w.mine && w.id !== "po";
  return (
    <section aria-labelledby={`work-${w.id}`} className="stamp p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`work-${w.id}`} className="pw-h4">{label}</h2>
        <Link href={href} className="btn btn-pink">Open the list <ArrowRight size={17} strokeWidth={2.4} aria-hidden /></Link>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Box label="To do" value={n(w.todo)} tint="bg-yellow-tint" note={w.note || (w.todo === 1 ? one : many)} />
        <Box label="Late" value={late ? n(w.late) : "-"} tint={w.late ? "bg-pink-tint" : undefined} note={late || undefined} />
        <Box label="Done today" value={n(w.done)} tint="bg-blue-tint" note={shared ? `${n(w.mine)} by you` : undefined} />
        <Box label="Target today" value={w.target && working ? n(w.target) : "-"} note={!working ? "Not a working day" : w.target ? toGo(w.done, w.target) : "No target set"}>
          {w.target > 0 && working && <Bar done={w.done} target={w.target} />}
        </Box>
      </dl>
      {w.first.length > 0 && (
        <>
          <h3 className="mt-6 text-[16px] font-extrabold">Do these first</h3>
          <WaitingList items={w.first} />
        </>
      )}
    </section>
  );
}

const Goal = ({ done, target, working }: { done: number; target: number; working: boolean }) =>
  !working || !target ? <>-</> : <span className="block min-w-[120px]"><span className="font-extrabold tabular-nums">{n(done)} of {n(target)}</span><Bar done={done} target={target} /><span className="meta block">{toGo(done, target)}</span></span>;
const Late = ({ v }: { v: number }) => (v ? <span className="chip !bg-pink !text-white">{n(v)}</span> : <>0</>);

/** Everyone's work in one table, for a manager or superadmin. */
function WorkTable({ work, working }: { work: Work[]; working: boolean }) {
  const late = work.flatMap(w => w.first.filter(x => x.late).map(x => ({ ...x, text: `${WORK[w.id].label}: ${x.text}` })));
  return (
    <>
      <Table head={["Work", "To do", "Late", "Done today", "Target today"]}>
        {work.flatMap(w => [
          <tr key={w.id} className="hover:bg-yellow-tint">
            <td><Link href={WORK[w.id].href} className="link-line font-extrabold">{WORK[w.id].label}</Link>{w.note && <span className="meta block">{w.note}</span>}</td>
            <td className="font-bold tabular-nums">{n(w.todo)}</td>
            <td className="tabular-nums">{WORK[w.id].late ? <Late v={w.late} /> : "-"}</td>
            <td className="font-bold tabular-nums">{n(w.done)}{!w.designers && w.people.length > 0 && <span className="meta block font-normal">{w.people.map(p => `${p.name} ${n(p.n)}`).join(", ")}</span>}</td>
            <td><Goal done={w.done} target={w.target} working={working} /></td>
          </tr>,
          ...(w.designers ?? []).map((d, i) => (
            <tr key={`${w.id}-${i}`}>
              <td className="lg:!pl-10">{d.name}<span className="meta block">Designer</span></td>
              <td className="tabular-nums">{n(d.todo)}</td><td className="tabular-nums"><Late v={d.late} /></td><td className="tabular-nums">{n(d.done)}</td>
              <td><Goal done={d.done} target={d.target} working={working} /></td>
            </tr>
          )),
        ])}
      </Table>
      {late.length > 0 && (
        <section aria-labelledby="late-work" className="stamp mt-6 p-5 md:p-6">
          <h2 id="late-work" className="pw-h4">Late work</h2>
          <p className="meta mt-1">Up to 5 of each kind. The full lists are on the work screens.</p>
          <div className="mt-2"><WaitingList items={late} /></div>
        </section>
      )}
    </>
  );
}

export default async function MyDayPage() {
  const admin = await requireAdminPage();
  const { work, targets, working } = await myDay(admin);
  if (!work.length) redirect("/admin");
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const all = work.length > CARDS, idle = work.every(w => !w.todo && !w.done);
  return (
    <>
      <PageHeader eyebrow={today} title={all ? "Today’s work" : "My day"}
        intro={all ? "What waits at each step, what is late, and what your team finished today." : `Hello, ${admin.name.split(" ")[0]}. This is your work for today. Late work comes first.`} />
      {all ? <WorkTable work={work} working={working} /> : <div className="grid gap-6">{work.map(w => <WorkCard key={w.id} w={w} working={working} />)}</div>}
      {!all && idle && <div className="mt-6"><Empty title="Nothing waits for you" body="New work appears here by itself." /></div>}
      {can(admin, "users.manage") && <TargetsEditor initial={targets} />}
    </>
  );
}
