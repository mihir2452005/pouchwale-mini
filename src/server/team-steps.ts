import "server-only";
import { eq } from "drizzle-orm";
import { fmtDate } from "@/lib/catalog";
import { STAGES, STAGE_LABEL, isStage, nextStage, type Stage } from "@/lib/production";
import { jobsBySlot } from "./artwork";
import { getDb, schema } from "./db";
import { designerOf } from "./designers";
import { log } from "./errors";
import { invoiceStates } from "./invoices";
import { jobBag, jobBagName, jobView, type JobView } from "./production";
import { adminLink, tellTeam } from "./team-mail";
import { stageTeam, tickedFor } from "./team-people";

/**
 * Emails to the team while an order moves on: each production stage hears when a job reaches it, Sales hears when an
 * order is approved, dispatched and delivered, and whoever works on an order hears when it is cancelled or its
 * delivery address changes. Emails to the factory and the designer show no prices, and only Dispatch sees the address
 * and phone number.
 */

type Order = typeof schema.orders.$inferSelect;
const o = schema.orders;

/** An email that can't be made never stops what was done. */
const safely = (what: string, job: () => Promise<unknown>) => job().then(() => {}, err => log("warn", "team email not made", { what, err: String(err) }));
const openAt = (link: string | null, where: string) => (link ? `Open it: ${link}` : `Open it in the admin panel under ${where}.`);
const isPaid = (x: Pick<Order, "paymentStatus">) => x.paymentStatus === "paid" || x.paymentStatus === "demo_unpaid";

const jobLines = (v: JobView) => [
  `Order: ${v.order.code}, ${v.order.name}`, `Make: ${v.label}`, ...(v.dims ? [`Size: ${v.dims}`] : []), `Pouches: ${v.pouches.toLocaleString("en-IN")}`,
  ...(v.order.dueAt && !v.order.timerStopped ? [`Dispatch by: ${fmtDate(v.order.dueAt)}`] : []),
];

/** A job waits at this stage now: to the logins of that stage and whoever is ticked for Production steps. `by`: who sent it on. */
export const tellStage = (jobId: string, stage: Stage, { note, by }: { note?: string; by?: string } = {}) => safely(`stage ${stage}`, async () => {
  const v = await jobView(jobId);
  if (!v?.po || v.order.status === "cancelled") return;
  const link = await adminLink(`/admin/production/${stage}`), label = STAGE_LABEL[stage], first = stage === "printing", from = STAGE_LABEL[STAGES[STAGES.indexOf(stage) - 1]];
  const inv = stage === "dispatch" ? (await invoiceStates([v.order.id])).get(v.order.id) : undefined;
  const mail = {
    subject: `${label}: ${v.code} is ready for you (PO ${v.po}, order ${v.order.code})`,
    text: [
      first ? `The customer approved ${v.code}. It now waits in ${label}.` : `${v.code} is done in ${from}. It now waits in ${label}.`, "",
      `PO: ${v.po}`, ...jobLines(v), ...(note ? [`Note from ${from}: ${note}`] : []),
      ...(stage === "dispatch" ? ["", "The delivery address is on the job.", inv?.status === "approved" && !inv.waitsForIrn ? `Invoice ${inv.number} is approved. Print it on the job and send it with the parcel.` : "The invoice is not approved yet. You get an email when it is."] : []),
      ...(first ? ["", "The production order is attached."] : []),
      "", "When it is finished, press Done in Production.", openAt(link, "Production"),
    ].join("\n"),
  };
  await tellTeam("production", async () => (first ? { mail: { ...mail, attachments: [{ filename: jobBagName(v), content: await jobBag(v) }] }, plain: { ...mail, text: mail.text.replace("The production order is attached.", "Print the production order from the job.") } } : { mail }), v.order.id, {
    also: await stageTeam(stage),
    // the New PO email says the same as the one to Printing
    not: [by, ...(first ? await tickedFor("po") : [])],
  });
});

/** A Done was taken back: the stage that was told a job is ready hears that it is not. */
export const tellNotReady = (jobId: string, stage: Stage, by: string) => safely(`undo ${stage}`, async () => {
  const next = nextStage(stage), v = await jobView(jobId);
  if (!v?.po || !isStage(next)) return;
  await tellTeam("production", {
    subject: `${STAGE_LABEL[next]}: ${v.code} is not ready yet (PO ${v.po}, order ${v.order.code})`,
    text: [`${v.code} went back to ${STAGE_LABEL[stage]}. Wait with it: you get another email when it is ready.`, "", `PO: ${v.po}`, ...jobLines(v)].join("\n"),
  }, v.order.id, { also: await stageTeam(next), not: by });
});

const MOVED = {
  approved: { subject: "Order approved", text: "The customer approved every design of this order. It is now in production." },
  dispatched: { subject: "Order dispatched", text: "This order has left, and the customer is told." },
  delivered: { subject: "Order delivered", text: "This order is delivered. Nothing more to do." },
} as const;

/** To whoever gets the new order emails, so Sales knows where an order stands. `by` already knows: they did it. */
export const tellSales = (orderId: string, step: keyof typeof MOVED, by?: string) => safely(`sales ${step}`, async () => {
  const [x] = await getDb().select().from(o).where(eq(o.id, orderId)).limit(1);
  if (!x || !isPaid(x)) return;
  const link = await adminLink(`/admin/orders/${x.code}`), { subject, text } = MOVED[step];
  await tellTeam("orders", {
    subject: `${subject}: ${x.code}, ${x.contactName}`,
    text: [text, "", `Order: ${x.code}`, `Customer: ${x.contactName}`, `Mobile: ${x.mobile}`,
      ...(step === "approved" && x.dispatchDueAt ? [`Dispatch by: ${fmtDate(x.dispatchDueAt)}`] : []),
      ...(step === "dispatched" ? [`Courier: ${x.courier || "not entered yet"}`, `AWB number: ${x.awb || "not entered yet"}`] : []),
      "", openAt(link, "Orders")].join("\n"),
  }, x.id, { not: by });
});

/** One variant approved: Printing hears of it, and Sales once all are. */
export const tellApproved = async (done: { jobId: string; all: boolean; order: Pick<Order, "id"> }, by?: string) => {
  await tellStage(done.jobId, "printing", { by });
  if (done.all) await tellSales(done.order.id, "approved", by);
};

/**
 * The order was cancelled, or opened again: to everyone who has work on it. Those who get the new order emails have
 * their own email about a cancelled order (cancelledMail), so they are left out of this one.
 */
export const tellWorkers = (x: Order, change: { cancelled: string } | { open: true }, by: { name: string; email: string }) => safely("cancelled", async () => {
  if (!isPaid(x)) return;
  const cancelled = "cancelled" in change, sales = await tickedFor("orders");
  const jobs = [...(await jobsBySlot(x.id)).values()], stages = [...new Set(jobs.flatMap(j => (isStage(j.stage) ? [j.stage] : [])))];
  const designing = !jobs.length || jobs.some(j => j.art !== "approved"), designer = designing ? await designerOf(x.id) : null;
  const to = [
    ...(stages.length ? [...(await stageTeam(...stages)), ...(await tickedFor("production")), ...(await tickedFor("po"))] : []),
    ...(designer?.active ? [designer.email] : []), ...(designing && !x.dispatchDueAt ? await tickedFor("artwork") : []),
    ...(cancelled ? [] : sales),
  ];
  await tellTeam("production", {
    subject: cancelled ? `STOP: order ${x.code} is cancelled` : `Order ${x.code} is open again`,
    text: [
      cancelled ? `Order ${x.code} from ${x.contactName} is cancelled. Stop any work on it, and do not send it.` : `Order ${x.code} from ${x.contactName} was cancelled and is now open again. Go on where you stopped.`, "",
      ...(cancelled ? [`Reason: ${change.cancelled}`] : []), `${cancelled ? "Cancelled" : "Opened"} by: ${by.name || by.email}`,
      ...(stages.length ? [`It ${cancelled ? "was" : "is"} in: ${stages.map(s => STAGE_LABEL[s]).join(", ")}`] : []),
    ].join("\n"),
  }, x.id, { only: to, not: [by.email, ...(cancelled ? sales : [])] });

  const inv = cancelled ? (await invoiceStates([x.id])).get(x.id) : undefined;
  if (inv && inv.status !== "approved") await tellTeam("invoices", {
    subject: `No invoice needed: order ${x.code} is cancelled`,
    text: `Order ${x.code} is cancelled, so its invoice is not needed any more. You do not have to approve it.`,
  }, x.id, { not: by.email });
});

/** What the parcel says, before and after: only these changes matter to Dispatch. */
type Parcel = Pick<Order, "contactName" | "address" | "city" | "pincode" | "mobile">;
const label = (p: Parcel) => `${p.contactName}\n${p.address}\n${p.city} ${p.pincode}\nMobile: ${p.mobile}`;

/** The address, name or phone number changed while the parcel is in Dispatch, or already on its way. `told`: who was emailed about it already. */
export const tellDispatchAddress = (x: { id: string; code: string }, before: Parcel, now: Parcel, told: (string | undefined)[]) => safely("address", async () => {
  if (label(before) === label(now)) return;
  const [order] = await getDb().select({ status: o.status }).from(o).where(eq(o.id, x.id)).limit(1);
  if (!order || ["delivered", "cancelled"].includes(order.status)) return;
  const stages = [...(await jobsBySlot(x.id)).values()].map(j => j.stage);
  const waits = stages.includes("dispatch"), left = stages.includes("done");
  if (!waits && !left) return; // Dispatch gets the new address with the job
  await tellTeam("production", {
    subject: `Dispatch: new delivery details for order ${x.code}`,
    text: [
      waits ? `The delivery details of order ${x.code} changed. Check the label before you send it.` : `The delivery details of order ${x.code} changed after the parcel left. Tell the courier.`,
      ...(waits && left ? ["One parcel of this order has already left. Tell the courier about that one."] : []),
      "", "New:", label(now), "", "Old:", label(before), "", openAt(await adminLink("/admin/production/dispatch"), "Production"),
    ].join("\n"),
  }, x.id, { also: await stageTeam("dispatch"), not: told });
});
