import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Gift, IndianRupee, KeyRound, LogIn, Mail, MapPin, MessageCircle, MousePointerClick, Package, Palette, type LucideIcon } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { kindsOf, listCustomerLogs, logParamsFor, personOf, type LogRow } from "@/server/customer-logs";
import { customerNo } from "@/lib/customer-no";
import { LOG_KINDS, isLogKind, isOurs, said, type LogKind } from "@/lib/customer-logs";
import { Empty, PageHeader, Pager, readParams } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Customer logs" };
const LIMIT = 50;
const ICON: Record<LogKind, LucideIcon> = { order: Package, payment: IndianRupee, artwork: Palette, chat: MessageCircle, kit: Gift, address: MapPin, site: MousePointerClick, signin: LogIn, otp: KeyRound, message: Mail };
const IST = { timeZone: "Asia/Kolkata" } as const;
const day = (d: Date) => d.toLocaleDateString("en-IN", { ...IST, weekday: "long", day: "numeric", month: "long", year: "numeric" });
const time = (d: Date) => d.toLocaleTimeString("en-IN", { ...IST, hour: "2-digit", minute: "2-digit" });

export default async function CustomerStory({ params, searchParams }: { params: Promise<{ who: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdminPage("customers.view");
  const person = await personOf((await params).who);
  if (!person) notFound();
  const { get, qs, offset } = await readParams(searchParams), asked = get("kind"), kind = isLogKind(asked) ? asked : undefined;
  const p = { mobile: person.mobile, ...logParamsFor(admin) };
  const [{ rows, total }, kinds] = await Promise.all([listCustomerLogs({ ...p, kind, limit: LIMIT, offset }), kindsOf(p)]);
  const all = Object.values(kinds).reduce((a, n) => a + n, 0), now = new Date(), today = day(now), yesterday = day(new Date(now.getTime() - 864e5));
  const days: { name: string; rows: LogRow[] }[] = [];
  for (const r of rows) { const name = day(r.at); if (days.at(-1)?.name === name) days.at(-1)!.rows.push(r); else days.push({ name, rows: [r] }); }
  const chip = (k: LogKind | "", label: string, n: number) => (
    <Link key={k} href={k ? `?kind=${k}` : "?"} scroll={false} aria-current={(kind ?? "") === k ? "true" : undefined}
      className={`rounded-full border-2 border-ink px-3 py-1 text-[14px] font-bold ${(kind ?? "") === k ? "bg-ink text-white" : "bg-white hover:bg-yellow"}`}>{label} <span className="tabular-nums">{n.toLocaleString("en-IN")}</span></Link>
  );

  return (
    <>
      <Link href="/admin/customer-logs" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All customers</Link>
      <PageHeader eyebrow="Customer logs" title={person.id ? person.name || person.mobile : "Not a customer yet"} intro={[customerNo(person.number), person.mobile].filter(Boolean).join(" · ")}
        actions={person.id && <Link href={`/admin/customers/${person.id}`} className="btn btn-outline">Customer profile</Link>} />
      <div role="group" aria-label="Show" className="mb-6 flex flex-wrap gap-2">
        {chip("", "Everything", all)}
        {(Object.keys(LOG_KINDS) as LogKind[]).filter(k => kinds[k]).map(k => chip(k, LOG_KINDS[k], kinds[k]!))}
      </div>
      <p className="mb-5 flex flex-wrap gap-x-5 gap-y-1 text-[14px] font-bold">
        {[["bg-yellow", "The customer"], ["bg-white", "Our team or the shop"], ["bg-pink-tint", "Something failed"]].map(([tone, text]) => <span key={text} className="flex items-center gap-2"><span aria-hidden className={`size-3.5 rounded-full border-2 border-ink ${tone}`} />{text}</span>)}
      </p>
      {!rows.length && <Empty title="Nothing here" body="Choose Everything to see all entries." />}
      <div className="grid gap-6">
        {days.map(d => (
          <section key={d.name}>
            <h2 className="mb-3 text-[17px] font-extrabold">{d.name === today ? `Today, ${d.name}` : d.name === yesterday ? `Yesterday, ${d.name}` : d.name}</h2>
            <ol className="overflow-hidden rounded-2xl border-2 border-ink bg-white">
              {d.rows.map(r => {
                const Icon = ICON[r.kind], ours = isOurs(r.kind, r.what), bad = r.what === "Payment failed" || r.what.startsWith("OTP not sent") || (r.kind === "message" && r.detail.startsWith("Failed"));
                return (
                  <li key={r.key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-b-2 border-ink/10 px-4 py-3 last:border-0 sm:grid-cols-[88px_auto_minmax(0,1fr)_auto] sm:items-center">
                    <span className="text-[14px] font-bold tabular-nums max-sm:order-last max-sm:col-start-2 max-sm:text-fg2">{time(r.at)}</span>
                    <span aria-hidden className={`grid size-9 place-items-center rounded-full border-2 border-ink ${bad ? "bg-pink-tint" : ours ? "bg-white" : "bg-yellow"}`}><Icon size={17} strokeWidth={2.4} /></span>
                    <span className="min-w-0">
                      <span className="block text-[16px] font-extrabold">{said(r.kind, r.what)}</span>
                      {r.detail && <span className="block break-words text-[15px] font-medium text-fg2">{r.detail}</span>}
                    </span>
                    {r.orderCode && <span className="text-[14px] font-bold max-sm:col-start-2">{can(admin, "orders.view") ? <Link href={`/admin/orders/${r.orderCode}`} className="link-line">{r.orderCode}</Link> : r.orderCode}</span>}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      <p className="meta mt-4">OTPs, sign-ins and steps on the site are kept for 400 days.</p>
      <Pager total={total} limit={LIMIT} offset={offset} base={qs} />
    </>
  );
}
