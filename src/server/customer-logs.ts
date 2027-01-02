import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { ADDRESS_CHANGED } from "@/lib/address";
import { inr } from "@/lib/catalog";
import { CUSTOMER_EMAILS, isCustomerEmail } from "@/lib/customer-emails";
import { isLogKind, type LogKind } from "@/lib/customer-logs";
import { browserOf } from "@/lib/device";
import { STEP_LABEL, spent, type Step } from "@/lib/journey";
import type { Admin } from "./auth";
import { getDb } from "./db";
import { TEAM_CHANNEL } from "./integrations";
import { customerNoSql, like, type ListParams } from "./queries";
import { UPDATE_EVENTS, isUpdateEvent } from "./whatsapp";

/**
 * Admin → Customer logs: everything a customer did, and every message sent to them, in one list. Nothing is saved for
 * it: each entry is read from where the shop already keeps it, so it goes back as far as those records do.
 */
type Raw = { key: string; at: string | Date; kind: LogKind; what: string; detail: string | null; n: number | null; ua: string | null; device: string | null; orderCode: string | null; mobile: string; name: string | null; customerId: string | null; customerNumber: number | null };
export type LogRow = Pick<Raw, "key" | "kind" | "what" | "orderCode" | "mobile" | "name" | "customerId" | "customerNumber"> & { at: Date; detail: string };
export type LogParams = Pick<ListParams, "q" | "from" | "to" | "limit" | "offset"> & { kind?: string; /** only this customer */ mobile?: string; /** without what belongs to orders: for a role that can't open them */ noOrders?: boolean };
export const logParamsFor = (admin: Pick<Admin, "permissions">) => ({ noOrders: !admin.permissions.includes("orders.view") });

/** From an order's history only what the customer did, or what happened to their money. The team's own notes stay on the order. */
const EVENT_KIND = sql`case
  when e.note like 'Placed on the website%' then 'order'
  when e.status = 'cancelled' and (e.note like 'Cancelled by the team%' or e.note like 'Not paid within%' or e.note like 'Razorpay could not start%') then 'order'
  when e.note like 'Payment received:%' or e.note like 'Payment failed:%' or e.note like 'Extra payment %' then 'payment'
  when e.note like '%uploaded by the customer:%' or e.note like 'The customer asked to change %' or e.note like '% approved by the customer%' then 'artwork'
  when e.note like ${`${ADDRESS_CHANGED}%`} then 'address' end`;
const EVENT_WHAT = sql`case
  when e.note like 'Placed on the website%' then 'Order placed'
  when e.note like 'Payment failed:%' then 'Payment failed' when e.note like 'Extra payment %' then 'Extra payment received' when e.note like 'Payment received:%' then 'Payment received'
  when e.note like '%uploaded by the customer:%' then 'Artwork sent' when e.note like 'The customer asked to change %' then 'Asked to change the design' when e.note like '% approved by the customer%' then 'Design approved'
  when e.status = 'cancelled' then 'Order cancelled' else 'Delivery address changed' end`;

const none = { text: sql`null::text`, n: sql`null::float8` };
type Cols = { key: SQL; at: SQL; kind: SQL; what: SQL; mobile: SQL; detail?: SQL; n?: SQL; ua?: SQL; device?: SQL; order?: SQL };
const pick = (c: Cols, from: SQL) => sql`(select ${c.key} as key, ${c.at} as at, ${c.kind} as kind, ${c.what} as what, ${c.detail ?? none.text} as detail, ${c.n ?? none.n} as n,
  ${c.ua ?? none.text} as ua, ${c.device ?? none.text} as device, ${c.order ?? none.text} as order_code, ${c.mobile} as mobile from ${from})`;

const SOURCES: { kinds: LogKind[]; ofOrders?: boolean; rows: SQL }[] = [
  { kinds: ["otp"], rows: pick({ key: sql`'otp-' || t.id`, at: sql`t.created_at`, kind: sql`'otp'`, mobile: sql`t.mobile`, ua: sql`t.user_agent`, n: sql`t.wrong_tries::float8`,
    what: sql`case t.result when 'sent' then 'OTP sent' when 'failed' then 'OTP not sent: SMS problem' else 'OTP not sent: limit reached' end`,
    detail: sql`concat_ws(' · ', case t.purpose when 'sign_in' then 'To sign in' when 'checkout' then 'At checkout' when 'form' then 'Sample kit form' end, case when t.result = 'sent' then case when t.verified_at is null then 'Not used' else 'Used' end end)` }, sql`customer_otps t`) },
  { kinds: ["signin"], rows: pick({ key: sql`'in-' || s.id`, at: sql`s.created_at`, kind: sql`'signin'`, what: sql`'Signed in'`, mobile: sql`s.mobile`, ua: sql`s.user_agent` }, sql`customer_sessions s`) },
  { kinds: ["signin"], rows: pick({ key: sql`'out-' || s.id`, at: sql`s.revoked_at`, kind: sql`'signin'`, what: sql`case when s.revoked_by is null then 'Signed out' else 'Signed out by the team' end`, mobile: sql`s.mobile`, ua: sql`s.user_agent` },
    sql`customer_sessions s where s.revoked_at is not null`) },
  { kinds: ["site"], rows: pick({ key: sql`'step-' || g.id`, at: sql`g.first_at`, kind: sql`'site'`, what: sql`g.step`, mobile: sql`g.mobile`, n: sql`g.ms::float8`, device: sql`g.device` },
    sql`journey_steps g where g.mobile is not null and g.step <> 'order'`) },
  { kinds: ["order", "payment", "artwork", "address"], ofOrders: true, rows: pick({ key: sql`'event-' || e.id`, at: sql`e.created_at`, kind: EVENT_KIND, what: EVENT_WHAT, mobile: sql`o.mobile`, order: sql`o.code`, detail: sql`e.note`,
    n: sql`case when e.note like 'Placed on the website%' then o.total::float8 end` }, sql`order_events e join orders o on o.id = e.order_id where (${EVENT_KIND}) is not null`) },
  { kinds: ["chat"], ofOrders: true, rows: pick({ key: sql`'chat-' || m.id`, at: sql`m.created_at`, kind: sql`'chat'`, what: sql`case when m.from_customer then 'Message from the customer' else 'Answer from ' || m.author end`, mobile: sql`o.mobile`, order: sql`o.code`, detail: sql`left(m.body, 500)` },
    sql`order_messages m join orders o on o.id = m.order_id`) },
  { kinds: ["kit"], rows: pick({ key: sql`'kit-' || l.id`, at: sql`l.created_at`, kind: sql`'kit'`, what: sql`case when l.kind = 'sampleKit' then 'Sample kit asked for' else 'Call-back asked for' end`, mobile: sql`l.phone`,
    detail: sql`concat_ws(' · ', l.ref, case when l.payment_status in ('pending', 'failed') then 'Shipping not paid' end)` }, sql`leads l`) },
  { kinds: ["payment"], rows: pick({ key: sql`'kitpaid-' || l.id`, at: sql`l.paid_at`, kind: sql`'payment'`, what: sql`'Sample kit shipping paid'`, mobile: sql`l.phone`, detail: sql`l.ref`, n: sql`l.amount::float8` }, sql`leads l where l.paid_at is not null`) },
  { kinds: ["kit"], rows: pick({ key: sql`'kitsent-' || l.id`, at: sql`l.sent_at`, kind: sql`'kit'`, what: sql`'Sample kit sent'`, mobile: sql`l.phone`, detail: sql`concat_ws(' · ', l.ref, l.courier, l.awb)` }, sql`leads l where l.sent_at is not null`) },
  { kinds: ["message"], rows: pick({ key: sql`'msg-' || m.id`, at: sql`m.created_at`, kind: sql`'message'`, what: sql`m.event`, mobile: sql`coalesce(o.mobile, l.phone)`, order: sql`o.code`, device: sql`m.channel`,
    detail: sql`concat_ws(' · ', case m.status when 'queued' then 'Waiting' when 'skipped' then 'Not sent' else initcap(m.status) end, case when m.channel = 'email' then 'To ' || m."to" end, m.error)` },
    sql`customer_messages m left join orders o on o.id = m.order_id left join leads l on m.order_id is null and l.ref = m.params ->> 0 where m.channel <> ${sql.raw(`'${TEAM_CHANNEL}'`)} and coalesce(o.mobile, l.phone) is not null`) },
  { kinds: ["message"], ofOrders: true, rows: pick({ key: sql`'bill-' || i.id`, at: sql`i.emailed_at`, kind: sql`'message'`, what: sql`case when i.kind = 'invoice' then 'Email: Invoice' else 'Email: Credit note' end`, mobile: sql`o.mobile`, order: sql`o.code`, detail: sql`concat_ws(' · ', 'Sent', i.number)` },
    sql`invoices i join orders o on o.id = i.order_id where i.emailed_at is not null`) },
];

/** What the database keeps in short, in words. */
function readable(r: Raw): LogRow {
  const { key, kind, orderCode, mobile, name, customerId, customerNumber } = r;
  let what = r.what, parts: (string | null | false)[] = [r.detail?.replace(`${ADDRESS_CHANGED}. `, "").replace(`${what}: `, "") ?? null];
  if (kind === "site") { what = STEP_LABEL[r.what as Step] ?? r.what; parts = [r.n ? `Stayed ${spent(r.n)}` : null, r.device && r.device[0].toUpperCase() + r.device.slice(1)]; }
  else if (kind === "otp") parts.push(!!r.n && `${r.n} wrong ${r.n === 1 ? "try" : "tries"}`, browserOf(r.ua));
  else if (kind === "signin") parts = [browserOf(r.ua)];
  else if (r.n !== null) parts.unshift(inr(r.n));
  if (kind === "message" && r.device) {
    const label = r.what === "sampleKit" ? "Sample kit" : isUpdateEvent(r.what) ? UPDATE_EVENTS[r.what].label : isCustomerEmail(r.what) ? CUSTOMER_EMAILS[r.what].label : r.what;
    what = `${r.device === "email" ? "Email" : "WhatsApp"}: ${label}`;
  }
  return { key, at: new Date(r.at), kind, what, detail: parts.filter(Boolean).join(" · "), orderCode, mobile, name, customerId, customerNumber };
}

export async function listCustomerLogs(p: LogParams = {}) {
  const kind = isLogKind(p.kind) ? p.kind : undefined;
  const sources = SOURCES.filter(s => (!kind || s.kinds.includes(kind)) && !(p.noOrders && s.ofOrders));
  if (!sources.length) return { rows: [] as LogRow[], total: 0 };
  const where: SQL[] = [sql`true`];
  if (kind) where.push(sql`x.kind = ${kind}`);
  if (p.mobile) where.push(sql`x.mobile = ${p.mobile}`);
  if (p.from) where.push(sql`x.at >= ${p.from.toISOString()}::timestamptz`);
  if (p.to) where.push(sql`x.at <= ${p.to.toISOString()}::timestamptz`);
  if (p.q) {
    const q = like(p.q), id = customerNoSql(sql`c.number`);
    // a whole customer ID means that customer only: C-1000 is not C-10001
    where.push(/^c-\d{4,}$/i.test(p.q) ? sql`${id} = ${p.q.toUpperCase()}` : sql`(x.mobile ilike ${q} or c.name ilike ${q} or c.email ilike ${q} or ${id} ilike ${q} or x.order_code ilike ${q})`);
  }
  const cond = sql.join(where, sql` and `), limit = Math.min(p.limit ?? 50, 5000), offset = p.offset ?? 0, db = getDb();
  // the name is needed for a search only: otherwise each source is cut to its newest rows before customers are looked up
  const from = (s: { rows: SQL }) => sql`${s.rows} x ${p.q ? sql`left join customers c on c.mobile = x.mobile` : sql``} where ${cond}`;
  const newest = sql.join(sources.map(s => sql`(select x.* from ${from(s)} order by x.at desc, x.key desc limit ${limit + offset})`), sql` union all `);
  const counts = sql.join(sources.map(s => sql`(select count(*) as n from ${from(s)})`), sql` union all `);
  const [list, count] = await Promise.all([
    db.execute<Raw>(sql`select y.key, y.at, y.kind, y.what, y.detail, y.n, y.ua, y.device, y.order_code as "orderCode", y.mobile, c.name, c.id as "customerId", c.number as "customerNumber"
      from (select * from (${newest}) z order by at desc, key desc limit ${limit} offset ${offset}) y left join customers c on c.mobile = y.mobile order by y.at desc, y.key desc`),
    db.execute<{ total: number }>(sql`select sum(n)::int as total from (${counts}) t`),
  ]);
  return { rows: list.rows.map(readable), total: count.rows[0].total };
}
