"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, CreditCard, Download, LogOut, PackageOpen } from "lucide-react";
import { inr, linePieces } from "@/lib/catalog";
import { useContent, useFill, useNames } from "@/content/SiteProvider";
import OrderCard from "./OrderCard";
import DeliveryAddress from "./DeliveryAddress";
import AskPouch, { PouchIcon } from "./AskPouch";
import ArtworkUpload from "@/components/artwork/ArtworkUpload";
import { payWithRazorpay } from "@/components/checkout/razorpay";
import { confirmExtraPayment, customerLogout, downloadInvoice, startExtraPayment } from "@/app/account-actions";
import { chatOpen } from "@/lib/chat";
import { useHold, useKeep } from "@/store/keep";
import type { CustomerOrder, CustomerRequest } from "@/server/customer";

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** "Your orders" for a signed-in customer: anything to pay first, then every order with tracking and full details. */
export default function CustomerOrders({ mobile, name, orders, payOn }: { mobile: string; name: string | null; orders: CustomerOrder[]; payOn: boolean }) {
  const { account: t, designer: d, messages } = useContent();
  const fill = useFill();
  const { describe } = useNames();
  const router = useRouter();
  const [leaving, startLeave] = useTransition();
  // the order whose chat is open; the pouch in the corner and the button on the order both open it
  const [ask, setAsk] = useState<string | null>(null);
  useKeep("ask", () => ask, setAsk);
  const chats = orders.flatMap(o => (o.chat ? [{ code: o.code, ...o.chat, open: chatOpen(o.status) }] : []));
  const due = orders.flatMap(o => o.requests.filter(r => r.status === "open").map(r => ({ r, order: o })));
  const PAYMENT: Record<string, string> = { paid: t.payPaid, pending: t.payPending, failed: t.payFailed, demo_unpaid: t.payDemo };

  return (
    <div className="grid gap-10">
      {/* who is signed in */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-ink pb-6">
        <div>
          <p className="pw-h3">{name ? fill(t.hello, { name: name.split(/\s+/)[0] }) : t.helloNoName}</p>
          <p className="meta mt-1">{fill(t.signedInAs, { mobile })}</p>
        </div>
        <button type="button" className="btn btn-outline" disabled={leaving}
          onClick={() => startLeave(async () => { await customerLogout(); router.refresh(); })}>
          <LogOut size={16} strokeWidth={2.4} aria-hidden /> {t.signOut}
        </button>
      </div>

      {/* anything the admin asked them to pay */}
      {due.length > 0 && (
        <section aria-labelledby="due-title" className="rounded-[20px] border-[3px] border-ink bg-yellow p-6 shadow-pw-lg md:p-8">
          <h2 id="due-title" className="pw-h3">{t.dueTitle}</h2>
          <p className="mt-2 max-w-[60ch] text-[16px] font-semibold leading-[1.5]">{fill(t.dueLead)}</p>
          {!payOn && <p className="mt-3 text-[15px] font-bold">{fill(messages.payOff)}</p>}
          <ul className="mt-6 grid gap-4">
            {due.map(({ r, order }) => <DueRow key={r.code} r={r} orderCode={order.code} payOn={payOn} />)}
          </ul>
        </section>
      )}

      {/* every order */}
      <section aria-labelledby="orders-title">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="orders-title" className="pw-h3">{t.ordersTitle}</h2>
          {orders.length > 0 && <p className="meta">{orders.length === 1 ? t.ordersCountOne : fill(t.ordersCount, { count: orders.length })}</p>}
        </div>
        {orders.length === 0 ? (
          <div className="stamp mt-6 grid justify-items-start gap-3 p-6 md:p-10">
            <PackageOpen size={36} strokeWidth={2.2} aria-hidden />
            <p className="pw-h3">{t.emptyTitle}</p>
            <p className="text-[16px] font-semibold text-fg2">{fill(t.emptyBody, { mobile })}</p>
            <Link href="/#order" className="btn btn-pink btn-pop mt-2">{t.emptyButton}</Link>
          </div>
        ) : (
          <div className="mt-6 grid gap-6">
            {orders.map((o, i) => {
              const owes = o.requests.some(r => r.status === "open");
              // paid, still open for artwork, and nothing sent yet (or the team asked for a change)
              const needsArt = o.artwork.canUpload && (!!o.artwork.feedback || o.artwork.designs.some(d => d.canUpload && !d.files.length));
              // our print design waits for their yes
              const toApprove = o.status !== "cancelled" && o.artwork.designs.some(d => d.step === "approve");
              return (
                <OrderCard key={o.code} defaultOpen={(i === 0 && orders.length === 1) || needsArt || toApprove || !!o.chat?.unread}
                  order={{ id: o.code, total: o.total, placedAt: o.placedAt, mobile, items: o.items.map((it, k) => ({ ...it, key: `${o.code}-${k}`, artworkName: it.artworkName ?? undefined })) as never }}
                  tracking={{ status: o.status, paymentStatus: o.paymentStatus, courier: o.courier, awb: o.awb, approvedAt: o.approvedAt, placedAt: o.placedAt, dispatchDueAt: o.dispatchDueAt ?? null, guaranteed: o.guaranteed ?? null, timer: o.timer, quality: o.quality }}
                  placedLine={fill(t.placedLine, { date: fmtDay(o.placedAt), total: inr(o.total), payment: PAYMENT[o.paymentStatus] ?? o.paymentStatus })}
                  stageLabel={o.status === "placed" && o.paymentStatus !== "paid" ? PAYMENT[o.paymentStatus] : undefined}
                  badge={<>
                    {owes && <span className="chip !bg-pink text-white">{t.dueBadge}</span>}
                    {toApprove && <span className="chip !bg-pink text-white">{t.approveBadge}</span>}
                    {!!o.chat?.unread && <span className="chip !bg-blue-tint">{o.chat.unread === 1 ? t.chatBadgeOne : fill(t.chatBadge, { n: o.chat.unread })}</span>}
                    {needsArt && <span className="chip !bg-orange-tint">{t.artworkBadge}</span>}
                  </>}>
                  {o.status !== "cancelled" && (
                    <div className="mb-8">
                      <ArtworkUpload key={JSON.stringify(o.artwork)} code={o.code} initial={o.artwork} look={o.items[0] ? { product: o.items[0].product as never, finish: o.items[0].finish as never, size: o.items[0].size as never } : undefined} />
                    </div>
                  )}
                  {o.chat && (
                    <button type="button" onClick={() => setAsk(o.code)} aria-haspopup="dialog"
                      className="mb-8 flex w-full items-center gap-4 rounded-[16px] border-2 border-ink bg-yellow-tint px-4 py-3 text-left transition-colors hover:bg-yellow">
                      <PouchIcon word={t.askWord} className="w-11 shrink-0" />
                      <span className="min-w-0"><span className="block text-[17px] font-extrabold">{t.askButton}</span>
                        <span className="meta block">{o.chat.designer ? fill(t.chatLead, { name: o.chat.designer }) : t.chatLeadNoName}</span></span>
                    </button>
                  )}
                  {details(o)}
                </OrderCard>
              );
            })}
          </div>
        )}
      </section>

      <AskPouch orders={chats} code={ask} onOpen={setAsk} onClose={() => setAsk(null)} onRead={() => router.refresh()} />
    </div>
  );

  /** Everything about one order: lines with sizes and prices, totals, delivery address, extra payments. */
  function details(o: CustomerOrder) {
    const row = (k: string, v: string, strong = false) => (
      <div className={`flex justify-between gap-4 py-1 ${strong ? "pt-2 text-[18px] font-extrabold" : ""}`}><dt className={strong ? "" : "font-semibold text-fg2"}>{k}</dt><dd className="text-right font-bold tabular-nums">{v}</dd></div>
    );
    const gstRate = o.subtotal ? Math.round((o.gst / o.subtotal) * 100) : 0;
    return (
      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
        <div>
          <h3 className="eyebrow">{t.itemsTitle}</h3>
          <ul className="mt-3 grid gap-3">
            {o.items.map((it, k) => (
              <li key={k} className="rounded-xl border-2 border-ink p-4">
                <div className="flex flex-wrap justify-between gap-3"><p className="font-extrabold">{describe(it as never)}</p><p className="font-extrabold tabular-nums">{inr(it.total)}</p></div>
                <p className="meta mt-1">{fill(t.itemLine, { qty: linePieces(it).toLocaleString("en-IN"), price: inr(it.perPiece) })}</p>
                {it.dims && <p className="meta mt-1">{fill(t.itemSize, it.dims)}</p>}
                {it.artworkName && <p className="meta mt-1">{fill(t.itemArtwork, { name: it.artworkName })}</p>}
              </li>
            ))}
          </ul>
          <dl className="mt-4 border-t-2 border-ink pt-3 text-[15px]">
            {row(d.rowSubtotal, inr(o.subtotal))}
            {row(fill(d.rowGst, { rate: gstRate }), inr(o.gst))}
            {row(d.rowShipping, o.shipping ? inr(o.shipping) : d.free)}
            {row(d.rowTotal, inr(o.total), true)}
          </dl>
        </div>
        <div className="grid content-start gap-6">
          <DeliveryAddress o={o} />
          {/* a v1 from before invoices existed sends none */}
          {(o.invoices ?? []).length > 0 && (
            <div>
              <h3 className="eyebrow">{t.invoiceTitle}</h3>
              <ul className="mt-2 grid gap-2">{o.invoices.map(i => <InvoiceRow key={i.id} inv={i} />)}</ul>
            </div>
          )}
          {o.requests.length > 0 && (
            <div>
              <h3 className="eyebrow">{t.extraTitle}</h3>
              <ul className="mt-2 grid gap-2">
                {o.requests.map(r => (
                  <li key={r.code} className="flex items-start justify-between gap-3 rounded-xl border-2 border-ink p-3">
                    <span><span className="block font-bold">{r.reason}</span><span className="meta">{r.code}{r.extraPieces ? ` · ${fill(t.extraPieces, { n: r.extraPieces.toLocaleString("en-IN") })}` : ""}</span></span>
                    <span className="text-right"><span className="block font-extrabold tabular-nums">{inr(r.amount)}</span>
                      <span className={`chip mt-1 ${r.status === "paid" ? "!bg-yellow" : "!bg-pink text-white"}`}>{r.status === "paid" && r.paidAt ? fill(t.extraPaid, { date: fmtDay(r.paidAt) }) : t.extraDue}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    );
  }
}

/** Downloads one invoice or credit note: the PDF comes through the same signed-in call as everything else here. */
function InvoiceRow({ inv }: { inv: CustomerOrder["invoices"][number] }) {
  const { account: t, forms: fm } = useContent();
  const fill = useFill();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const get = () => start(async () => {
    setError("");
    const r = await downloadInvoice(inv.id).catch(() => null);
    if (!r?.ok) return setError(r?.error ?? fm.offline);
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: "application/pdf" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: r.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  return (
    <li>
      <button type="button" className="btn btn-outline" onClick={get} disabled={pending}><Download size={16} strokeWidth={2.4} aria-hidden /> {fill(inv.kind === "invoice" ? t.invoiceDownload : t.creditDownload, { number: inv.number })}</button>
      {error && <p role="alert" className="mt-2 text-[14px] font-bold">{error}</p>}
    </li>
  );
}

/** One payment asked for, with its Pay button: Razorpay's window, then our server checks the signature. */
function DueRow({ r, orderCode, payOn }: { r: CustomerRequest; orderCode: string; payOn: boolean }) {
  const { account: t, checkout: c, forms: fm } = useContent();
  const fill = useFill();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);
  useHold(pending); // no automatic update of the page while the payment window is open

  const pay = () => start(async () => {
    setError("");
    const s = await startExtraPayment(r.code).catch(() => null);
    if (!s) return setError(fm.offline);
    if (!s.ok) return setError(s.error);
    const outcome = await payWithRazorpay({
      ...s.razorpay, code: s.code, mobile: s.mobile, name: s.name,
      shopName: c.payName, description: `${r.reason} · ${fill(t.dueFor, { id: orderCode })}`, failedReason: c.payFailedReason,
    }).catch(() => null);
    if (!outcome) return setError(c.payWindowFailed);
    if ("closed" in outcome) return;
    if ("failed" in outcome) return setError(fill(c.payFailed, { reason: outcome.failed, id: r.code }));
    const done = await confirmExtraPayment({ code: r.code, ...outcome.paid }).catch(() => null);
    if (!done) return setError(fill(c.payUnconfirmed, { id: r.code }));
    if (!done.ok) return setError(done.error);
    setPaid(true);
    router.refresh();
  });

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-ink bg-white p-4 md:p-5">
      <div className="min-w-0">
        <p className="text-[17px] font-extrabold">{r.reason}</p>
        <p className="meta mt-1">{fill(t.dueFor, { id: orderCode })} · {r.code}{r.extraPieces ? ` · ${fill(t.extraPieces, { n: r.extraPieces.toLocaleString("en-IN") })}` : ""}</p>
        {error && <p role="alert" className="mt-2 flex items-center gap-2 text-[14px] font-bold"><CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{error}</p>}
      </div>
      {paid ? (
        <p className="flex items-center gap-2 font-extrabold" role="status"><CircleCheck size={20} strokeWidth={2.6} aria-hidden className="text-pink" /> {t.paidThanks}</p>
      ) : (
        <button type="button" className="btn btn-pink btn-pop" onClick={pay} disabled={!payOn || pending}>
          <CreditCard size={17} strokeWidth={2.4} aria-hidden /> {pending ? t.paying : fill(t.pay, { amount: inr(r.amount) })}
        </button>
      )}
    </li>
  );
}
