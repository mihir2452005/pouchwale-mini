import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { inr } from "@/lib/catalog";
import { ALERTS, ALERT_KINDS, detailsIn, messageProblem, metaText, type AlertKind, type AlertSetting, type AlertSettings } from "@/lib/team-alerts";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { PAYMENT } from "./team-mail";
import { sendTemplateValues } from "./whatsapp";

/**
 * WhatsApp alerts to the team's own numbers about new orders and artwork (Admin → Team alerts). They use the Meta keys
 * of Customer updates, but have their own switches. Sent after the customer's answer, and never fail what the customer
 * did. Each one is logged in `customer_messages` with channel "team". Stored in `settings` under "teamAlerts".
 */

const KEY = "teamAlerts";
export const TEAM_CHANNEL = "team";

export async function getTeamAlerts(): Promise<AlertSettings> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).limit(1);
  const saved = (row?.value ?? {}) as Partial<AlertSettings>;
  return Object.fromEntries(ALERT_KINDS.map(k => [k, {
    on: false, people: [], message: ALERTS[k].message, template: ALERTS[k].template, language: "en", ...saved[k],
  } satisfies AlertSetting])) as unknown as AlertSettings;
}

const Setting = z.object({
  on: z.boolean(),
  people: z.array(z.object({
    name: z.string().trim().max(60),
    mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Each number must be a 10-digit Indian mobile number."),
  })).max(10, "Add at most 10 numbers."),
  message: z.string().trim().max(2000),
  template: z.string().trim().max(512).regex(/^[a-z0-9_]*$/, "A template name has only small letters, numbers and _ (as in Meta)."),
  language: z.string().trim().regex(/^[a-zA-Z]{2,3}(_[a-zA-Z]{2,4})?$/, "A language code looks like en, en_US or hi."),
});
export const TeamAlertsInput = z.object({ orders: Setting, artwork: Setting });

export async function saveTeamAlerts(input: z.infer<typeof TeamAlertsInput>, adminId: string) {
  for (const k of ALERT_KINDS) {
    const a = input[k], name = ALERTS[k].label;
    const problem = messageProblem(k, a.message);
    if (problem) throw badRequest(`${name}: ${problem}`);
    if (new Set(a.people.map(p => p.mobile)).size !== a.people.length) throw badRequest(`${name}: the same number is there twice.`);
    if (a.on && !a.people.length) throw badRequest(`${name} is on: add at least one number.`);
    if (a.on && !a.template) throw badRequest(`${name} is on: add its template name.`);
  }
  const before = await getTeamAlerts();
  await getDb().insert(schema.settings).values({ key: KEY, value: input, updatedBy: adminId })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: input, updatedBy: adminId, updatedAt: new Date() } });
  return { before, after: input };
}

/* ---------- Sending ---------- */

/** WhatsApp's limit for a whole message is 1,024 letters: the longest details are cut until it fits. */
function valuesFor(message: string, vars: Record<string, string>) {
  const values = detailsIn(message).map(k => (vars[k] || "-").replace(/\s+/g, " ").trim());
  let over = metaText(message).length + values.reduce((n, v) => n + v.length, 0) - 1000;
  while (over > 0) {
    const i = values.reduce((max, v, j) => (v.length > values[max].length ? j : max), 0);
    if (values[i].length <= 40) break;
    const keep = Math.max(40, values[i].length - over);
    over -= values[i].length - keep;
    values[i] = `${values[i].slice(0, keep - 1)}…`;
  }
  return values;
}

async function sendAlert(kind: AlertKind, a: AlertSetting, mobile: string, vars: Record<string, string>, orderId: string | null) {
  const values = valuesFor(a.message, vars);
  const r = await sendTemplateValues(mobile, a.template, a.language, values);
  await getDb().insert(schema.customerMessages).values({
    orderId, channel: TEAM_CHANNEL, event: kind, to: mobile, template: a.template, params: values,
    status: r.ok ? "sent" : "failed", providerId: r.ok ? r.id : null, error: r.ok ? null : r.error,
  });
  return r;
}

type Order = typeof schema.orders.$inferSelect;

/** Tells the chosen numbers about an order. `artwork` says what was sent. Never throws: each result is logged. */
export async function alertTeam(kind: AlertKind, o: Order, link: string | null, { artwork = "" } = {}) {
  try {
    if (!hasDatabase()) return;
    const a = (await getTeamAlerts())[kind];
    if (!a.on || !a.people.length) return;
    const vars = {
      order: o.code, name: o.contactName, mobile: o.mobile, items: o.items.map(i => i.description).join("; "), total: inr(o.total),
      payment: PAYMENT[o.paymentStatus] ?? o.paymentStatus, address: `${o.address}, ${o.city} ${o.pincode}`, city: o.city,
      gstin: o.gstin ?? "", link: link ?? "", artwork,
    };
    await Promise.all(a.people.map(async p => {
      try {
        const r = await sendAlert(kind, a, p.mobile, vars, o.id);
        if (!r.ok) log("warn", "team WhatsApp alert not sent", { kind, order: o.code, error: r.error });
      } catch (err) {
        log("warn", "team WhatsApp alert failed", { kind, order: o.code, err: String(err) });
      }
    }));
  } catch (err) {
    log("warn", "team WhatsApp alerts failed", { kind, err: String(err) });
  }
}

/** The saved message, with sample details, to one number. */
export async function sendTestAlert(kind: AlertKind, mobile: string) {
  const a = (await getTeamAlerts())[kind];
  if (!a.template) throw badRequest("Add the template name first, then save.");
  const r = await sendAlert(kind, a, mobile, Object.fromEntries(Object.entries(ALERTS[kind].details).map(([k, d]) => [k, d.sample])), null);
  if (!r.ok) throw badRequest(r.error);
  return `Sent to ${mobile}. Check WhatsApp on that phone.`;
}
