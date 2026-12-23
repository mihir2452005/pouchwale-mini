import type { ReactNode } from "react";
import type { AccessHistory as History } from "@/server/otp-history";
import { Card, fmtDateTime } from "./ui";

/** "Chrome on Android" from a browser's user agent; enough to tell a customer's devices apart. */
export function deviceOf(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "an unknown system";
  return `${browser} on ${os}`;
}

const FIRST = 8;
const PURPOSE = { sign_in: "To sign in to Your orders", checkout: "At checkout", form: "Sample kit or call-back form" } as const;
const SIGN_IN = {
  open: ["Signed in now", "bg-blue-tint"], left: ["Logged out", "bg-white"], team: ["Signed out by your team", "bg-orange-tint"], expired: ["Ended after 30 days", "bg-white"],
} as const;

const times = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

function Badge({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`shrink-0 self-start rounded-full border-2 border-ink px-2.5 py-0.5 text-[13px] font-extrabold ${tone}`}>{children}</span>;
}

function Row({ when, badge, lines }: { when: Date; badge: ReactNode; lines: (string | null)[] }) {
  return (
    <li className="rounded-xl border-2 border-ink p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><span className="font-extrabold tabular-nums">{fmtDateTime(when)}</span>{badge}</div>
      {lines.filter(Boolean).map((l, i) => <p key={i} className="mt-1 break-words text-[14px] font-medium text-fg2">{l}</p>)}
    </li>
  );
}

/** The newest few, with the rest one click away. */
function List({ rows, total, empty }: { rows: ReactNode[]; total: number; empty: string }) {
  if (!rows.length) return <p className="meta mt-3">{empty}</p>;
  const rest = rows.slice(FIRST);
  return (
    <>
      <ul className="mt-4 grid gap-2">{rows.slice(0, FIRST)}</ul>
      {rest.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-2 text-[15px] font-extrabold underline underline-offset-4">Show {rest.length} older</summary>
          <ul className="mt-2 grid gap-2">{rest}</ul>
        </details>
      )}
      {total > rows.length && <p className="meta mt-3">The newest {rows.length} of {total.toLocaleString("en-IN")} are listed.</p>}
    </>
  );
}

function otpBadge(o: History["otps"][number]) {
  if (o.result === "blocked") return <Badge tone="bg-orange-tint">Not sent: limit reached</Badge>;
  if (o.result === "failed") return <Badge tone="bg-pink-tint">Not sent: SMS problem</Badge>;
  return o.verifiedAt ? <Badge tone="bg-blue-tint">Sent and used</Badge> : <Badge tone="bg-white">Sent, not used</Badge>;
}

/** Admin → Customers → a customer: every sign-in to Your orders and every OTP asked for with this mobile. */
export function AccessHistory({ h }: { h: History }) {
  const { totals: t } = h;
  const allOtps = t.sent + t.failed + t.blocked;
  const from = (ip: string | null, ua: string | null) => `${deviceOf(ua)}${ip ? ` · IP ${ip}` : ""}`;
  return (
    <div className="mt-6 grid items-start gap-6 xl:grid-cols-2">
      <Card>
        <h2 id="sign-ins" className="pw-h4 scroll-mt-8">Sign-in history</h2>
        <p className="mt-2 text-[15px] font-bold">Signed in {times(t.signIns, "time")}{h.signIns[0] ? `, last on ${fmtDateTime(h.signIns[0].createdAt)}` : ""}.</p>
        <List total={t.signIns} empty="This customer has not signed in to Your orders yet." rows={h.signIns.map(s => (
          <Row key={s.id} when={s.createdAt} badge={<Badge tone={SIGN_IN[s.state][1]}>{SIGN_IN[s.state][0]}</Badge>}
            lines={[from(s.ip, s.userAgent), `Last used ${fmtDateTime(s.lastSeenAt)}`]} />
        ))} />
      </Card>
      <Card>
        <h2 id="otps" className="pw-h4 scroll-mt-8">OTP history</h2>
        <p className="mt-2 text-[15px] font-bold">
          {times(t.sent, "OTP")} sent, {t.used.toLocaleString("en-IN")} used. {times(t.wrong, "wrong code")} typed.
          {t.failed > 0 && ` ${times(t.failed, "SMS problem")}.`}{t.blocked > 0 && ` Limit reached ${times(t.blocked, "time")}.`}
        </p>
        <List total={allOtps} empty="No OTPs recorded for this mobile yet." rows={h.otps.map(o => (
          <Row key={o.id} when={o.createdAt} badge={otpBadge(o)} lines={[
            o.purpose ? PURPOSE[o.purpose] : null,
            [o.verifiedAt && `Code entered ${fmtDateTime(o.verifiedAt)}`, o.wrongTries > 0 && times(o.wrongTries, "wrong try", "wrong tries"), o.provider && `By ${o.provider}`].filter(Boolean).join(" · ") || null,
            from(o.ip, o.userAgent),
          ]} />
        ))} />
        <p className="meta mt-4">OTPs sent before this list was added (December 2026) are not counted. The code itself is never saved. History is kept for 400 days.</p>
      </Card>
    </div>
  );
}
