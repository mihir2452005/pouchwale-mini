import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, bigint, bigserial, boolean, customType, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import type { DesignData } from "../../lib/design-look";
import type { FinalInvoice, InvoiceDraft, InvoiceKind, InvoiceStatus } from "../../lib/invoice";
import type { PoSheet } from "../../lib/po-sheet";
import type { ArtStep, JobStage, Layer, Stage } from "../../lib/production";

/**
 * Pouchwale Mini database (v1).
 * Money is always in paise (integer). Every table has created_at; rows people edit also have updated_at.
 * Change the schema here, then run `npm run db:generate` to write a migration into /drizzle.
 */

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updated = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/* ---------- Admin access ---------- */

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  permissions: text("permissions").array().notNull().default(sql`'{}'::text[]`),
  createdAt: created(),
  updatedAt: updated(),
});

export const adminUsers = pgTable("admin_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isSuperadmin: boolean("is_superadmin").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
  /** This person's own access, ticked by a superadmin; it replaces what the role allows. Null = the same as the role. */
  permissions: text("permissions").array(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  /** Two-step login: the authenticator app's secret, encrypted with SETTINGS_SECRET (set while setting it up). */
  totpSecret: text("totp_secret"),
  /** When two-step login was switched on; null = off (a secret without this is a setup not yet confirmed). */
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  /** The last 30-second code step used, so the same code can't log in twice. */
  totpLastStep: bigint("totp_last_step", { mode: "number" }),
  /** Two-step login removed for this admin by a superadmin: not asked of them even while the site requires it. */
  totpExempt: boolean("totp_exempt").notNull().default(false),
  /** A starting or reset password, shown to another admin: it must be changed before anything else. */
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  createdAt: created(),
  updatedAt: updated(),
}, t => [uniqueIndex("admin_users_email_uq").on(sql`lower(${t.email})`), index("admin_users_role_idx").on(t.roleId)]);

/** What a login may do, in a query that joins its role. Superadmins may do everything whatever this says. */
export const adminAccess = sql<string[] | null>`coalesce(${adminUsers.permissions}, ${roles.permissions})`;

export const adminSessions = pgTable("admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  adminId: uuid("admin_id").notNull().references(() => adminUsers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  /** Last request with this session (updated every few minutes); 12 hours without use ends it. */
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  createdAt: created(),
}, t => [index("admin_sessions_admin_idx").on(t.adminId), index("admin_sessions_expires_idx").on(t.expiresAt)]);

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  /** After this the key stops working (keys are made for 90 days at most). */
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: created(),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  actorId: uuid("actor_id").references(() => adminUsers.id, { onDelete: "set null" }),
  actorEmail: text("actor_email"),
  action: text("action").notNull(),
  target: text("target"),
  before: jsonb("before"),
  after: jsonb("after"),
  createdAt: created(),
}, t => [index("audit_log_created_idx").on(t.createdAt), index("audit_log_action_idx").on(t.action)]);

/* ---------- Site content, catalog and settings (edited in the admin panel) ---------- */

/** One row per content section; the value holds only the fields an admin changed (defaults live in code). */
export const contentSections = pgTable("content_sections", {
  section: text("section").primaryKey(),
  data: jsonb("data").notNull().default({}),
  /** Saved but not yet published (Admin → Website content → Publish); null when the section has no pending changes. */
  draft: jsonb("draft"),
  updatedBy: uuid("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
  updatedAt: updated(),
});

/** Key/value settings: "pricing" (the live price list, GST, shipping) and "pricing_draft" (saved, not yet published). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => adminUsers.id, { onDelete: "set null" }),
  updatedAt: updated(),
});

export const media = pgTable("media", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
}, t => [index("media_created_idx").on(t.createdAt)]);

/** The moving pictures of the customer emails (src/server/email-picture.ts), drawn once; made again when one is missing. */
export const emailPictures = pgTable("email_pictures", {
  id: text("id").primaryKey(),
  data: bytea("data").notNull(),
  createdAt: created(),
});

/* ---------- Customers, orders and enquiries ---------- */

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: integer("number").unique("customers_number_uq"), // the customer ID, 1 = C-0001: given by the database itself (drizzle/0043)
  mobile: text("mobile").notNull().unique(),
  name: text("name"),
  email: text("email"),
  source: text("source").notNull().default("order"), // where we first met them: order | sample_kit | sign_in (callback: before 2027)
  notes: text("notes").notNull().default(""),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: created(),
  updatedAt: updated(),
}, t => [index("customers_last_activity_idx").on(t.lastActivityAt), index("customers_created_idx").on(t.createdAt)]);

/** A customer's login (Your orders). The cookie names a row here; the team can end it from Admin → Customers. */
export const customerSessions = pgTable("customer_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  mobile: text("mobile").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: created(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedBy: uuid("revoked_by").references(() => adminUsers.id, { onDelete: "set null" }),
}, t => [index("customer_sessions_mobile_idx").on(t.mobile), index("customer_sessions_created_idx").on(t.createdAt)]);

/** Where on the shop the code was asked for: Your orders, checkout, or the sample kit form. */
export const OTP_PURPOSES = ["sign_in", "checkout", "form"] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];
/** sent: the SMS company took it; failed: it refused or didn't answer; blocked: the number had reached its limit. */
export type OtpResult = "sent" | "failed" | "blocked";

/** Every OTP asked for on the shop (never the code itself), for the history in Admin → Customers. */
export const customerOtps = pgTable("customer_otps", {
  id: uuid("id").primaryKey().defaultRandom(),
  mobile: text("mobile").notNull(),
  purpose: text("purpose").$type<OtpPurpose>(),
  result: text("result").$type<OtpResult>().notNull(),
  provider: text("provider"),
  txHash: text("tx_hash"), // finds the row again when the code is typed in
  wrongTries: integer("wrong_tries").notNull().default(0),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: created(),
}, t => [index("customer_otps_mobile_idx").on(t.mobile, t.createdAt), index("customer_otps_created_idx").on(t.createdAt)]);

export const ORDER_STATUSES = ["placed", "artwork_pending", "artwork_approved", "in_production", "quality_check", "dispatched", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const PAYMENT_STATUSES = ["demo_unpaid", "pending", "paid", "failed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type OrderItem = {
  product: string; finish: string; size: string; qty: number;
  /** how many different designs (artworks) the pieces are split into; older orders have none = 1 */
  variants?: number;
  artworkName?: string | null; description: string; perPiece: number; subtotal: number; gst: number; shipping: number; total: number;
  /** Height, width and gusset in mm when ordered (sizes can change later in Admin → Prices). Older orders have none. */
  dims?: { w: number; h: number; g: number };
};

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** ORD-0001, ORD-0002, … in the order they came in; the format is set in Admin → Codes (src/server/order-code.ts) */
  code: text("code").notNull().unique(),
  /** The random PWM number the order had before the ORD series; only on orders from before it. */
  oldCode: text("old_code"),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  status: text("status").$type<OrderStatus>().notNull().default("placed"),
  /** demo_unpaid (payments switched off), pending (Razorpay opened), paid (signature or webhook verified), failed */
  paymentStatus: text("payment_status").$type<PaymentStatus>().notNull().default("demo_unpaid"),
  items: jsonb("items").$type<OrderItem[]>().notNull(),
  itemCount: integer("item_count").notNull(),
  pieces: integer("pieces").notNull(),
  subtotal: integer("subtotal").notNull(),
  gst: integer("gst").notNull(),
  shipping: integer("shipping").notNull(),
  total: integer("total").notNull(),
  contactName: text("contact_name").notNull(),
  mobile: text("mobile").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull().default(""),
  pincode: text("pincode").notNull(),
  gstin: text("gstin"),
  /** where the order confirmation email goes (optional at checkout; older orders have none) */
  email: text("email"),
  acks: jsonb("acks").notNull(),
  razorpayOrderId: text("razorpay_order_id"),
  razorpayPaymentId: text("razorpay_payment_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  /** paise sent back through Razorpay (the order's own payment; an extra payment has its own) */
  refunded: integer("refunded").notNull().default(0),
  /** one try to order from the shop's cart (src/store/cart.ts): the same try again finds the order it already made */
  attempt: text("attempt"),
  courier: text("courier"),
  awb: text("awb"),
  internalNotes: text("internal_notes").notNull().default(""),
  /** What the team asked the customer to change in their artwork (shown in Your orders); cleared by the next upload. */
  artworkFeedback: text("artwork_feedback"),
  /** Set when the artwork is approved: the dispatch date promised then (end of that day in India), and whether it is
   *  guaranteed (approved within Admin → Prices & sizes → approval days of the order). Kept as promised even if the
   *  rules change later. Orders approved before these existed have none. */
  dispatchDueAt: timestamp("dispatch_due_at", { withTimezone: true }),
  dispatchGuaranteed: boolean("dispatch_guaranteed"),
  /** The team's changes to the timer (src/server/order-timer.ts): stopped since, the working days it stood still so far,
   *  and whether the dispatch date was picked by hand. */
  timerStoppedAt: timestamp("timer_stopped_at", { withTimezone: true }),
  timerPausedDays: integer("timer_paused_days").notNull().default(0),
  dueEdited: boolean("due_edited").notNull().default(false),
  /** When the order moves on by itself (src/lib/pipeline.ts), set when the artwork is approved. None: moved by hand. */
  autoProductionAt: timestamp("auto_production_at", { withTimezone: true }),
  autoQualityAt: timestamp("auto_quality_at", { withTimezone: true }),
  autoDispatchAt: timestamp("auto_dispatch_at", { withTimezone: true }),
  /** Since when the automatic steps are on hold. */
  autoHeldAt: timestamp("auto_held_at", { withTimezone: true }),
  /** The customer agreed at checkout to get order updates on WhatsApp (Admin → Customer updates). Older orders: yes. */
  whatsappUpdates: boolean("whatsapp_updates").notNull().default(true),
  /** The mobile was checked by OTP when the order was placed. false: a demo order (no SMS keys), so the number may
   *  not be the customer's and gets no WhatsApp updates. null: placed before this was recorded. */
  phoneVerified: boolean("phone_verified"),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
  /** The PO the team made for this order (Admin → Purchase orders): one for all its item codes. */
  poNumber: text("po_number"),
  poDate: date("po_date"),
  poNote: text("po_note").notNull().default(""),
  poSavedAt: timestamp("po_saved_at", { withTimezone: true }),
  poSavedBy: uuid("po_saved_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
  updatedAt: updated(),
}, t => [
  index("orders_customer_idx").on(t.customerId),
  index("orders_status_idx").on(t.status),
  index("orders_placed_idx").on(t.placedAt),
  index("orders_pincode_idx").on(t.pincode),
  index("orders_mobile_idx").on(t.mobile),
  index("orders_light_idx").on(t.id, t.status, t.paymentStatus, t.poNumber),
  uniqueIndex("orders_razorpay_order_uq").on(t.razorpayOrderId),
  uniqueIndex("orders_old_code_uq").on(t.oldCode),
  index("orders_payments_idx").on(sql`(coalesce(${t.paidAt}, ${t.placedAt}))`, t.code, t.id, t.paymentStatus, t.total, t.refunded, t.paidAt, t.placedAt).where(sql`${t.razorpayOrderId} is not null`),
  uniqueIndex("orders_po_number_uq").on(sql`lower(${t.poNumber})`),
]);

/** The item code of every variant of an order (src/server/item-codes.ts); `slot` counts the order's variants from 1. */
export const itemCodes = pgTable("item_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  slot: integer("slot").notNull(),
  number: bigint("number", { mode: "number" }).notNull(),
  code: text("code").notNull(),
  createdAt: created(),
}, t => [
  uniqueIndex("item_codes_order_slot_uq").on(t.orderId, t.slot),
  uniqueIndex("item_codes_number_uq").on(t.number),
  uniqueIndex("item_codes_code_uq").on(t.code),
]);

export const orderEvents = pgTable("order_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  note: text("note").notNull().default(""),
  actorId: uuid("actor_id").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
}, t => [index("order_events_order_idx").on(t.orderId), index("order_events_created_idx").on(t.createdAt)]);

/**
 * Every update sent (or tried) to a customer, on WhatsApp or by email. A WhatsApp message is handed to our WhatsApp bot
 * under this row's id: `nextAt` is set while that still has to happen, `providerId` once the bot has it. The bot's
 * reports (sent, delivered, read, failed) update `status` (src/server/whatsapp.ts).
 */
export const CUSTOMER_MESSAGE_STATUSES = ["queued", "sent", "delivered", "read", "failed", "skipped"] as const;
export type CustomerMessageStatus = (typeof CUSTOMER_MESSAGE_STATUSES)[number];

export const customerMessages = pgTable("customer_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
  channel: text("channel").notNull().default("whatsapp"),
  event: text("event").notNull(),
  to: text("to").notNull(),
  template: text("template").notNull().default(""),
  /** the values filled into the template, as sent (no secrets) */
  params: jsonb("params").$type<string[]>().notNull().default([]),
  status: text("status").$type<CustomerMessageStatus>().notNull(),
  providerId: text("provider_id"),
  /** the message as the bot gets it, until the bot has it */
  botBody: jsonb("bot_body").$type<import("../wa-bot").BotMessage>(),
  tries: integer("tries").notNull().default(0),
  nextAt: timestamp("next_at", { withTimezone: true }),
  error: text("error"),
  actorId: uuid("actor_id").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
  updatedAt: updated(),
}, t => [
  index("customer_messages_order_idx").on(t.orderId),
  index("customer_messages_created_idx").on(t.createdAt),
  uniqueIndex("customer_messages_provider_uq").on(t.providerId),
  index("customer_messages_next_idx").on(t.nextAt).where(sql`"next_at" is not null`),
]);

/** Emails the mail server did not take: the 5-minute timer sends them again (src/server/mail-retry.ts). */
export const mailOutbox = pgTable("mail_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** its line in customer_messages, which then says that it went out after all */
  messageId: uuid("message_id"),
  mail: jsonb("mail").$type<{ to: string[]; subject: string; text: string; html?: string; replyTo?: string; attachments: { filename: string; content: string; cid?: string }[] }>().notNull(),
  tries: integer("tries").notNull().default(1),
  nextAt: timestamp("next_at", { withTimezone: true }).notNull(),
  createdAt: created(),
}, t => [index("mail_outbox_next_idx").on(t.nextAt)]);

/**
 * Extra amounts an admin asks a customer to pay after the order, for example the extra pieces made (±tolerance).
 * The customer sees and pays them in "Your orders" on the shop; paid only after our server checks Razorpay's signature.
 */
export const PAYMENT_REQUEST_STATUSES = ["open", "paid", "cancelled"] as const;
export type PaymentRequestStatus = (typeof PAYMENT_REQUEST_STATUSES)[number];

export const paymentRequests = pgTable("payment_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  /** paise, GST included */
  amount: integer("amount").notNull(),
  reason: text("reason").notNull(),
  extraPieces: integer("extra_pieces"),
  status: text("status").$type<PaymentRequestStatus>().notNull().default("open"),
  razorpayOrderId: text("razorpay_order_id"),
  razorpayPaymentId: text("razorpay_payment_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  refunded: integer("refunded").notNull().default(0),
  /** it paid for the order itself (asked for on an order whose checkout was never paid), not for something extra */
  forOrder: boolean("for_order").notNull().default(false),
  createdBy: uuid("created_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
  updatedAt: updated(),
}, t => [
  index("payment_requests_order_idx").on(t.orderId),
  index("payment_requests_status_idx").on(t.status),
  uniqueIndex("payment_requests_razorpay_order_uq").on(t.razorpayOrderId),
]);

/**
 * Artwork the customer uploads after paying. Files are kept in this database in pieces (artwork_chunks), so a large
 * print file never has to sit in memory whole. Files sent together share a submission number; a later submission
 * replaces the earlier one, which stays here for the team. `complete` turns true once every piece has arrived.
 */
export type ArtworkKind = "customer" | "proof" | "preview";
export const artworkFiles = pgTable("artwork_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  submission: integer("submission"),
  /** customer: what the customer sent; proof: the designer's version in the company format; preview: pictures of the proof */
  kind: text("kind").$type<ArtworkKind>().notNull().default("customer"),
  /** which design of the order the file is for (1 = the first); an order has one design per variant of each line */
  slot: integer("slot").notNull().default(1),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  parts: integer("parts").notNull(),
  complete: boolean("complete").notNull().default(false),
  /** what the safety check found (src/lib/artwork-risks.ts): null = not checked yet, empty = nothing */
  risks: text("risks").array(),
  createdAt: created(),
}, t => [index("artwork_files_order_idx").on(t.orderId), index("artwork_files_created_idx").on(t.createdAt)]);

export const artworkChunks = pgTable("artwork_chunks", {
  fileId: uuid("file_id").notNull().references(() => artworkFiles.id, { onDelete: "cascade" }),
  part: integer("part").notNull(),
  data: bytea("data").notNull(),
}, t => [primaryKey({ columns: [t.fileId, t.part] })]);

/**
 * One variant of an order from the moment its artwork goes to the designer (src/server/production.ts): the designer's
 * version, the customer's approval, its production order, and the stage it is at. An order without rows was approved
 * before this existed and keeps the old way.
 */
export const productionJobs = pgTable("production_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  slot: integer("slot").notNull(),
  art: text("art").$type<ArtStep>().notNull().default("designing"),
  /** what the artwork manager told the designer */
  designerNote: text("designer_note").notNull().default(""),
  routedAt: timestamp("routed_at", { withTimezone: true }).notNull().defaultNow(),
  routedBy: uuid("routed_by").references(() => adminUsers.id, { onDelete: "set null" }),
  /** the submission (artwork_files) that is the designer's newest version */
  proof: integer("proof"),
  proofAt: timestamp("proof_at", { withTimezone: true }),
  proofBy: uuid("proof_by").references(() => adminUsers.id, { onDelete: "set null" }),
  /** what the customer asked to change; cleared by the designer's next version */
  customerNote: text("customer_note"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  /** the admin who recorded an approval given by phone; none: the customer approved it on the shop */
  approvedBy: uuid("approved_by").references(() => adminUsers.id, { onDelete: "set null" }),
  /** the production order: 26-27/1 is year "26-27", number 1 */
  poYear: text("po_year"),
  poSeq: integer("po_seq"),
  poDate: date("po_date"),
  /** the layers as they were set for this finish when the PO was made */
  layers: jsonb("layers").$type<Layer[]>(),
  /** the other boxes of its PDF: the setup of that day, and what was typed over by hand */
  sheet: jsonb("sheet").$type<PoSheet>(),
  /** where it waits now; "done" once dispatched; none before the approval */
  stage: text("stage").$type<JobStage>(),
  stageAt: timestamp("stage_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated(),
}, t => [
  uniqueIndex("production_jobs_order_slot_uq").on(t.orderId, t.slot),
  uniqueIndex("production_jobs_po_uq").on(t.poYear, t.poSeq),
  index("production_jobs_stage_idx").on(t.stage),
  index("production_jobs_art_idx").on(t.art),
]);

/** The designer an order was given to, and the state of its chat with the customer (src/server/designers.ts, chat.ts). */
export const orderChats = pgTable("order_chats", {
  orderId: uuid("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
  designerId: uuid("designer_id").references(() => adminUsers.id, { onDelete: "set null" }),
  assignedBy: uuid("assigned_by").references(() => adminUsers.id, { onDelete: "set null" }),
  assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  /** the newest message each side has read, and the newest one it was emailed about */
  customerRead: bigint("customer_read", { mode: "number" }).notNull().default(0),
  designerRead: bigint("designer_read", { mode: "number" }).notNull().default(0),
  /** the customer sees only the messages after this one (the team sees all) */
  customerFrom: bigint("customer_from", { mode: "number" }).notNull().default(0),
  customerMailed: bigint("customer_mailed", { mode: "number" }).notNull().default(0),
  customerMailedAt: timestamp("customer_mailed_at", { withTimezone: true }),
  designerMailed: bigint("designer_mailed", { mode: "number" }).notNull().default(0),
  designerMailedAt: timestamp("designer_mailed_at", { withTimezone: true }),
}, t => [index("order_chats_designer_idx").on(t.designerId)]);

/** Kept for good: triggers in the database (drizzle/0026) refuse to delete or change a message, also when its order is deleted. */
export const orderMessages = pgTable("order_messages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  orderId: uuid("order_id").notNull().references(() => orderChats.orderId, { onDelete: "restrict" }),
  fromCustomer: boolean("from_customer").notNull(),
  adminId: uuid("admin_id").references(() => adminUsers.id, { onDelete: "set null" }),
  /** the name at the time, so it stays when a login is removed */
  author: text("author").notNull(),
  body: text("body").notNull(),
  /** made by the sender's screen: the same message sent twice is kept once */
  clientKey: uuid("client_key").notNull(),
  createdAt: created(),
}, t => [index("order_messages_order_idx").on(t.orderId, t.id), index("order_messages_created_idx").on(t.createdAt), uniqueIndex("order_messages_key_uq").on(t.orderId, t.clientKey)]);

/** Every Done (and Undo) pressed on a job, with who and when. */
export const jobSteps = pgTable("job_steps", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  jobId: uuid("job_id").notNull().references(() => productionJobs.id, { onDelete: "cascade" }),
  stage: text("stage").$type<Stage>().notNull(),
  undone: boolean("undone").notNull().default(false),
  note: text("note").notNull().default(""),
  actorId: uuid("actor_id").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
}, t => [index("job_steps_job_idx").on(t.jobId)]);

/**
 * GST invoices and credit notes (src/server/invoices.ts). `draft` is what the accountant checks; approving freezes the
 * whole document in `final` and gives it the next number of the financial year. After that a database trigger refuses
 * every change to it and its deletion (drizzle/0025_invoices.sql); corrections are credit notes.
 */
export const invoices = pgTable("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").$type<InvoiceKind>().notNull().default("invoice"),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
  /** credit notes: the invoice it takes back */
  invoiceId: uuid("invoice_id").references((): AnyPgColumn => invoices.id, { onDelete: "restrict" }),
  status: text("status").$type<InvoiceStatus>().notNull().default("draft"),
  /** taken back in full by credit notes: the order can have a new invoice */
  closed: boolean("closed").notNull().default(false),
  /** goes up with every change, so two people never overwrite each other */
  version: integer("version").notNull().default(1),
  draft: jsonb("draft").$type<InvoiceDraft>(),
  /** fingerprint of the order the draft was made from: a later change to the order is noticed */
  source: text("source"),
  final: jsonb("final").$type<FinalInvoice>(),
  fy: text("fy"),
  seq: integer("seq"),
  number: text("number"),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  taxable: integer("taxable").notNull().default(0),
  cgst: integer("cgst").notNull().default(0),
  sgst: integer("sgst").notNull().default(0),
  igst: integer("igst").notNull().default(0),
  total: integer("total").notNull().default(0),
  /** why the accountant sent it back */
  backNote: text("back_note"),
  approvedBy: uuid("approved_by").references(() => adminUsers.id, { onDelete: "set null" }),
  approvedByName: text("approved_by_name"),
  emailedAt: timestamp("emailed_at", { withTimezone: true }),
  emailError: text("email_error"),
  /** the government's e-invoice number, its acknowledgement and the text of its signed QR code (e-invoice.ts) */
  irn: text("irn"),
  irnAck: text("irn_ack"),
  irnAckAt: text("irn_ack_at"),
  irnQr: text("irn_qr"),
  /** what the government's system said last, and since when it has been asked without an answer (gst-portal.ts) */
  irnError: text("irn_error"),
  irnTriedAt: timestamp("irn_tried_at", { withTimezone: true }),
  ewayBill: text("eway_bill"),
  /** made in the company's own accounts and uploaded as a PDF (invoice_files), with the company's number: no seq */
  own: boolean("own").notNull().default(false),
  createdAt: created(),
  updatedAt: updated(),
}, t => [
  uniqueIndex("invoices_order_open_uq").on(t.orderId).where(sql`${t.kind} = 'invoice' and not ${t.closed}`),
  uniqueIndex("invoices_seq_uq").on(t.kind, t.fy, t.seq),
  uniqueIndex("invoices_number_uq").on(t.number),
  uniqueIndex("invoices_irn_uq").on(t.irn),
  index("invoices_order_idx").on(t.orderId),
  index("invoices_issued_idx").on(t.issuedAt),
  index("invoices_status_idx").on(t.status),
  index("invoices_irn_wait_idx").on(t.orderId).where(sql`${t.status} = 'approved' and not ${t.own} and ${t.irn} is null and coalesce(${t.final} -> 'buyer' ->> 'gstin', '') <> ''`),
  index("invoices_sent_idx").on(t.kind, sql`coalesce(${t.issuedAt}, ${t.updatedAt})`).where(sql`${t.status} = 'approved' and not (${t.status} = 'approved' and not ${t.own} and ${t.irn} is null and coalesce(${t.final} -> 'buyer' ->> 'gstin', '') <> '')`),
]);

/** The PDF of an uploaded invoice or credit note (invoices.own). */
export const invoiceFiles = pgTable("invoice_files", {
  invoiceId: uuid("invoice_id").primaryKey().references(() => invoices.id, { onDelete: "restrict" }),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => adminUsers.id, { onDelete: "set null" }),
  createdAt: created(),
});

export const LEAD_STATUSES = ["new", "sent", "cancelled"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const leads = pgTable("leads", {
  id: uuid("id").primaryKey().defaultRandom(),
  ref: text("ref").notNull().unique(),
  kind: text("kind").notNull(),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  topic: text("topic"),
  message: text("message"),
  // sample-kit requests: where to post it and what they will pack
  email: text("email"),
  address: text("address"),
  pincode: text("pincode"),
  product: text("product"),
  phoneVerified: boolean("phone_verified").notNull().default(false),
  // the kit's shipping, paid online: null when there is nothing to pay (paise, GST included)
  paymentStatus: text("payment_status").$type<PaymentStatus>(),
  amount: integer("amount"),
  razorpayOrderId: text("razorpay_order_id"),
  razorpayPaymentId: text("razorpay_payment_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  refunded: integer("refunded").notNull().default(0),
  status: text("status").$type<LeadStatus>().notNull().default("new"),
  internalNotes: text("internal_notes").notNull().default(""),
  // the parcel of a sample kit that was posted
  courier: text("courier"),
  awb: text("awb"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated(),
}, t => [index("leads_created_idx").on(t.createdAt), index("leads_status_idx").on(t.status), index("leads_customer_idx").on(t.customerId),
  uniqueIndex("leads_razorpay_order_uq").on(t.razorpayOrderId)]);

/* ---------- Analytics (first-party, anonymous) and rate limits ---------- */

/** page_view: a visit; configure: a price asked for in the designer; add_to_cart: the cart priced (it holds items); order_placed. */
export const FUNNEL_EVENTS = ["page_view", "configure", "add_to_cart", "checkout_view", "order_placed", "sample_kit"] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

/** Anonymous: a random visitor id kept in the browser for a year, never a name, number or IP. */
export const events = pgTable("events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  type: text("type").$type<FunnelEvent>().notNull(),
  visitorId: text("visitor_id").notNull(),
  path: text("path").notNull(),
  referrer: text("referrer"),
  device: text("device"),
  /** counted on the shop customers use. false: from before 26 Dec 2026, when only the team's own visits to v1 were counted */
  fromShop: boolean("from_shop").notNull().default(false),
  createdAt: created(),
}, t => [index("events_created_idx").on(t.createdAt), index("events_type_created_idx").on(t.type, t.createdAt),
  // "counted once every 30 minutes" looks up one visitor's recent steps
  index("events_visitor_type_created_idx").on(t.visitorId, t.type, t.createdAt)]);

/**
 * The customer journey: one row per visitor, visit and step (src/lib/journey.ts). `mobile` is filled once the customer
 * gave it; `countedTo` is up to when this visit's time was added, so a report sent twice counts once.
 */
export const journeySteps = pgTable("journey_steps", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  visitorId: text("visitor_id").notNull(),
  visitAt: timestamp("visit_at", { withTimezone: true }).notNull(),
  step: text("step").notNull(),
  mobile: text("mobile"),
  device: text("device"),
  ms: integer("ms").notNull().default(0),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull(),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull(),
  countedTo: timestamp("counted_to", { withTimezone: true }),
}, t => [uniqueIndex("journey_steps_visit_step_uq").on(t.visitorId, t.visitAt, t.step),
  index("journey_steps_mobile_idx").on(t.mobile, t.firstAt).where(sql`${t.mobile} is not null`), index("journey_steps_last_idx").on(t.lastAt),
  index("journey_steps_named_idx").on(t.firstAt).where(sql`${t.mobile} is not null`)]);

/** The pouches somebody designed, screen by screen (src/lib/design-look.ts); `screen` is the last one they were on, 1 to 5. */
export const designLooks = pgTable("design_looks", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  visitorId: text("visitor_id").notNull(),
  look: text("look").notNull(),
  mobile: text("mobile"),
  device: text("device"),
  screen: integer("screen").notNull(),
  added: boolean("added").notNull().default(false),
  data: jsonb("data").$type<DesignData>().notNull(),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull(),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull(),
}, t => [uniqueIndex("design_looks_visitor_look_uq").on(t.visitorId, t.look),
  index("design_looks_mobile_idx").on(t.mobile, t.lastAt).where(sql`${t.mobile} is not null`), index("design_looks_first_idx").on(t.firstAt)]);

/** Every press of a button in the shop (src/lib/slide-map.ts). */
export const presses = pgTable("presses", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  visitorId: text("visitor_id").notNull(),
  press: text("press").notNull(),
  mobile: text("mobile"),
  device: text("device"),
  at: timestamp("at", { withTimezone: true }).notNull(),
}, t => [uniqueIndex("presses_visitor_press_at_uq").on(t.visitorId, t.press, t.at), index("presses_at_idx").on(t.at)]);

/** Whose browser it is, from the moment a mobile was given until the log out. */
export const visitorLinks = pgTable("visitor_links", {
  visitorId: text("visitor_id").primaryKey(),
  mobile: text("mobile").notNull(),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
}, t => [primaryKey({ columns: [t.key, t.windowStart] })]);

/**
 * India's pincodes with their city (district) and state, from the Department of Posts' All India Pincode Directory
 * (data.gov.in). Filled from Admin → Payments, OTP & email → Pincode directory; one row per pincode.
 */
export const pincodes = pgTable("pincodes", {
  pincode: text("pincode").primaryKey(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  /** the town of its main post office (Kadi for 382715); null in lists loaded before towns were kept */
  town: text("town"),
  /** inside the city of its district (city pincodes), so the city comes first and the town is the second choice */
  urban: boolean("urban"),
});
