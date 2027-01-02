import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { ADDRESS_CHANGED } from "@/lib/address";
import { inr } from "@/lib/catalog";
import { CUSTOMER_EMAILS, isCustomerEmail } from "@/lib/customer-emails";
import { LOG_GROUPS, isLogGroup, isLogKind, type LogGroup, type LogKind } from "@/lib/customer-logs";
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
export type LogParams = Pick<ListParams, "q" | "from" | "to" | "limit" | "offset"> & { kind?: string; /** only this customer */ mobile?: string; /** only customers of this group (LOG_GROUPS) */ did?: string; /** without what belongs to orders: for a role that can't open them */ noOrders?: boolean };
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
    n: sql`case when e.note like 'Placed on the website%' or e.note like 'Payment received:%' then o.total::float8 end` }, sql`order_events e join orders o on o.id = e.order_id where (${EVENT_KIND}) is not null`) },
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

/** A search by name, mobile, email or customer ID (c: customers), or by an order. A whole customer ID means that customer only: C-1000 is not C-10001. */
function found(search: string, mobile: SQL, order: SQL) {
  const q = like(search), id = customerNoSql(sql`c.number`);
  return /^c-\d{4,}$/i.test(search) ? sql`${id} = ${search.toUpperCase()}` : sql`(${mobile} ilike ${q} or c.name ilike ${q} or c.email ilike ${q} or ${id} ilike ${q} or ${order})`;
}

const sourcesFor = (p: LogParams, kind?: LogKind) => SOURCES.filter(s => (!kind || s.kinds.includes(kind)) && !(p.noOrders && s.ofOrders));

export async function listCustomerLogs(p: LogParams = {}) {
  const kind = isLogKind(p.kind) ? p.kind : undefined;
  const sources = sourcesFor(p, kind);
  if (!sources.length) return { rows: [] as LogRow[], total: 0 };
  const where: SQL[] = [sql`true`];
  if (kind) where.push(sql`x.kind = ${kind}`);
  if (p.mobile) where.push(sql`x.mobile = ${p.mobile}`);
  if (isLogGroup(p.did)) where.push(sql`x.mobile in (select g.mobile from ${grouped(p)} g where ${GROUP[p.did]})`);
  if (p.from) where.push(sql`x.at >= ${p.from.toISOString()}::timestamptz`);
  if (p.to) where.push(sql`x.at <= ${p.to.toISOString()}::timestamptz`);
  if (p.q) where.push(found(p.q, sql`x.mobile`, sql`x.order_code ilike ${like(p.q)}`));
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

/* ---------- one line per customer ---------- */

/** isOurs() from src/lib/customer-logs.ts, the other way round */
const THEIRS = sql`(x.kind <> 'message' and x.what not like 'Answer from %' and x.what not in ('Order cancelled', 'Sample kit sent', 'Signed out by the team'))`;
const many = (what: SQL) => sql`(count(*) filter (where ${what}))::int`;
/** Everybody who did something in the period, once, with what they did. */
function grouped(p: LogParams) {
  const all = sql.join(sourcesFor(p).filter(s => !s.kinds.includes("message")).map(s => sql`select * from ${s.rows} s where s.mobile <> ''${p.from ? sql` and s.at >= ${p.from.toISOString()}::timestamptz` : sql``}${p.to ? sql` and s.at <= ${p.to.toISOString()}::timestamptz` : sql``}`), sql` union all `);
  return sql`(select x.mobile, max(x.at) as at, (array_agg(x.key order by x.at desc, x.key desc))[1] as key, (array_agg(x.kind order by x.at desc, x.key desc))[1] as kind, (array_agg(x.what order by x.at desc, x.key desc))[1] as what,
      ${many(sql`x.what = 'Order placed'`)} as orders, ${many(sql`x.what in ('Payment received', 'Extra payment received')`)} as paid, ${many(sql`x.what = 'Payment failed'`)} as failed,
      coalesce(max(x.at) filter (where x.what = 'Payment failed') > coalesce(max(x.at) filter (where x.what = 'Payment received'), '-infinity'), false) as unpaid,
      ${many(sql`x.kind = 'artwork'`)} as artwork, ${many(sql`x.kind = 'chat'`)} as messages, ${many(sql`x.what = 'Sample kit asked for'`)} as kits, ${many(sql`x.what = 'Signed in'`)} as "signIns",
      ${many(sql`x.kind = 'otp'`)} as otps, coalesce(bool_or(x.kind = 'otp' and x.detail like '%Used'), false) as used, array_agg(distinct x.order_code) filter (where x.order_code is not null) as codes
    from (${all}) x where ${THEIRS} group by x.mobile)`;
}
const GROUP: Record<LogGroup, SQL> = {
  order: sql`g.orders > 0`, failed: sql`g.unpaid`, artwork: sql`g.artwork > 0`, chat: sql`g.messages > 0`, kit: sql`g.kits > 0`, noentry: sql`(g.otps > 0 and not g.used and g."signIns" = 0)`,
};
export type PersonRow = { mobile: string; at: Date; key: string; kind: LogKind; what: string; orders: number; paid: number; failed: number; unpaid: boolean; artwork: number; messages: number; kits: number; signIns: number; otps: number; used: boolean; name: string | null; customerId: string | null; customerNumber: number | null };

/** The customers of the period, whoever did something last on top, and how many are in each group (the search counts, the group doesn't). */
export async function listPeople(p: LogParams = {}) {
  const db = getDb(), groups = (Object.keys(LOG_GROUPS) as LogGroup[]).filter(g => !(p.noOrders && LOG_GROUPS[g].orders));
  const did = isLogGroup(p.did) && groups.includes(p.did) ? p.did : undefined;
  const from = sql`${grouped(p)} g left join customers c on c.mobile = g.mobile where ${p.q ? found(p.q, sql`g.mobile`, sql`exists (select 1 from unnest(g.codes) o where o ilike ${like(p.q)})`) : sql`true`}`;
  const [list, count] = await Promise.all([
    db.execute<Omit<PersonRow, "at"> & { at: string | Date }>(sql`select g.mobile, g.at, g.key, g.kind, g.what, g.orders, g.paid, g.failed, g.unpaid, g.artwork, g.messages, g.kits, g."signIns", g.otps, g.used, c.name, c.id as "customerId", c.number as "customerNumber"
      from ${from} and ${did ? GROUP[did] : sql`true`} order by g.at desc, g.mobile limit ${Math.min(p.limit ?? 25, 5000)} offset ${p.offset ?? 0}`),
    db.execute<Record<LogGroup | "everybody", number>>(sql`select count(*)::int as everybody, ${sql.join(groups.map(k => sql`${many(GROUP[k])} as ${sql.raw(k)}`), sql`, `)} from ${from}`),
  ]);
  const counts = count.rows[0];
  return { rows: list.rows.map(r => ({ ...r, what: r.kind === "site" ? STEP_LABEL[r.what as Step] ?? r.what : r.what, at: new Date(r.at) }) as PersonRow), groups, did, counts, total: did ? counts[did] : counts.everybody };
}

/** How many entries of each kind one customer has. */
export async function kindsOf(p: LogParams & { mobile: string }) {
  const rows = sql.join(sourcesFor(p).map(s => sql`select x.kind from ${s.rows} x where x.mobile = ${p.mobile}`), sql` union all `);
  const r = await getDb().execute<{ kind: LogKind; n: number }>(sql`select kind, count(*)::int as n from (${rows}) t group by kind`);
  return Object.fromEntries(r.rows.map(x => [x.kind, x.n])) as Partial<Record<LogKind, number>>;
}

/** Whose logs an address names: a customer's id, or, for a mobile that never became a customer, one of its OTPs (so no mobile number is in the address). */
export async function personOf(who: string) {
  const id = /^(?:otp-)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(who)?.[1];
  if (!id) return null;
  const r = await getDb().execute<{ mobile: string; id: string | null; name: string | null; number: number | null }>(who.startsWith("otp-")
    ? sql`select t.mobile, c.id, c.name, c.number from customer_otps t left join customers c on c.mobile = t.mobile where t.id = ${id}`
    : sql`select mobile, id, name, number from customers where id = ${id}`);
  return r.rows[0] ?? null;
}
