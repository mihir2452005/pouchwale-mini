"use server";

import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { revalidatePath, updateTag } from "next/cache";
import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { designsOf, jobsBySlot } from "@/server/artwork";
import { teamSays } from "@/server/chat";
import type { ChatView } from "@/lib/chat";
import { getDb, schema } from "@/server/db";
import { createSession, destroySession, clientInfo, twoFactorRequired, can, isOwner, type Admin } from "@/server/auth";
import { knownBrowser } from "@/server/admin-device";
import { checkLoginCode, sendLoginCode, tellNewBrowser } from "@/server/admin-login-code";
import { decryptSecret, encryptSecret } from "@/server/secrets";
import { matchTotp, newTotpSecret, totpUri } from "@/server/totp";
import { DUMMY_HASH, hashPassword, randomToken, sha256, verifyPassword } from "@/server/crypto";
import { badRequest, conflict, forbidden, log, notFound } from "@/server/errors";
import { rateLimit, visitorLimit } from "@/server/rate-limit";
import { act } from "@/server/act";
import { audit } from "@/server/audit";
import { draftWhenReady, tellCreditNeeded } from "@/server/invoices";
import { assignItemCodes, saveItemCodeFormat } from "@/server/item-codes";
import { saveCodeFormat } from "@/server/order-code";
import { parcelProblem } from "@/lib/kit";
import { needsSetup, recoveryFingerprint, recoveryOpen, recoveryTokenOk, RECOVERY_KEY, setupTokenOk } from "@/server/admin-state";
import { ALL_PERMISSIONS, ALL_SCOPES, API_KEY_DAYS, ARTWORK_PERMS, DESIGN_PERMS, SCOPE_NEEDS, accessOf, isPermission, managedLogin, type ApiScope } from "@/server/permissions";
import { PricingSchema, TAGS, getContentForAdmin, getPricingForAdmin } from "@/server/site";
import { DETAILS_CHANGED } from "@/lib/address";
import { same } from "@/lib/merge";
import { fmtDate, inr } from "@/lib/catalog";
import { planAfterHold, rankOf, stepsLeft } from "@/lib/pipeline";
import { STAGE_LABEL, isStage, orderStatusOf, stagePerm } from "@/lib/production";
import {
  PoSheetInput, ProofStart, SetupInput, askNewFile, changeDesigner, finishProof, finishStage, jobView, recordApproval, refreshPoSetup, savePoSheet as savePoSheetHere, saveSetup, sendToDesigner, setAwb, startProof, tellDesigner, tellDesignerApproved, tellNewDesigner, tellNewPo, undoStage,
} from "@/server/production";
import { getClosed, saveHolidays as saveHolidaysHere, setDispatchDate as setDispatchDateHere, startTimer, stopTimer, type OrderMove } from "@/server/order-timer";
import { saveJourneySettings } from "@/server/journey";
import { TargetsInput, saveTargets } from "@/server/my-day";
import { CapacityInput, saveCapacity } from "@/server/capacity";
import { adminLink, cancelledMail, teamLook, tellTeam } from "@/server/team-mail";
import { tellApproved, tellDispatchAddress, tellNotReady, tellSales, tellStage, tellWorkers } from "@/server/team-steps";
import { OTHERS_KEPT, Was, keepOthers, mergeForm, oneAtATime } from "@/server/merge";
import { isContentKey, mergeContent, parseSection } from "@/content/validate";
import { tidyLayout } from "@/content/layout";
import { TEXT_KEY, setTextAt, textEntries } from "@/content/textKeys";
import { CONTENT, defaultContent, type ContentKey } from "@/content/registry";
import { LEAD_STATUSES, ORDER_STATUSES } from "@/server/db/schema";
import { goesLive, liveSiteUrl, pingLiveSite, readLiveSnapshot, saveLiveSnapshot, type LivePart } from "@/server/live";
import { addressLine, endAllCustomerSessions, newRequestCode } from "@/server/customer";
import { upsertCustomer } from "@/server/store";
import { isValidGstin } from "@/lib/gstin";
import { getPincodeView, savePincodeKey as savePincodeKeyHere, stageUploadPart, startGovDownload, type PincodeView } from "@/server/pincodes";
import { unpackRows } from "@/lib/pincodes";
import { STATUS_EVENT, WhatsAppInput, checkBot, isUpdateEvent, notifyCustomer, saveWhatsApp, sendTestUpdate } from "@/server/whatsapp";
import { drawEmailPictures, mailAddressChanged, mailCustomerNow, mailKitSent, mailSample, tellCustomer } from "@/server/customer-mail";
import { EMAIL_KEYS, isCustomerEmail } from "@/lib/customer-emails";
import { TEAM_EMAILS, TEAM_EVENT_LABEL, WORDED, fillWording, samplesFor } from "@/lib/team-emails";
import { CustomerEmailsInput, IntegrationsInput, TeamEmailsInput, buildIntegrations, saveCustomerEmails, getTeamEmails, saveTeamEmails, sendEmail, forgetIntegrations, checkOtp, checkRazorpayKeys, getEmailConfig, getOtpConfig, getPaymentConfig, sendOtp, sendWith } from "@/server/integrations";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const Email = z.email("Enter a valid email address.").max(200).transform(s => s.trim().toLowerCase());
const Password = z.string().min(10, "Use at least 10 characters.").max(200);
const Name = z.string().trim().min(2, "Enter a name.").max(120);

/* ---------- First admin, login and logout ---------- */

/** Creates the first superadmin. Works only while no admin exists at all (checked again inside the transaction). */
export async function setupFirstAdmin(_: unknown, form: FormData): Promise<Result> {
  const parsed = z.object({ name: Name, email: Email, password: Password, confirm: z.string(), token: z.string().max(500).optional() })
    .refine(v => v.password === v.confirm, { message: "The two passwords don't match.", path: ["confirm"] })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { ip } = await clientInfo();
  try { await rateLimit(`setup:${ip}`, 5, 600); } catch (e) { return { ok: false, error: (e as Error).message }; }
  // on the internet an empty admin table (a new or moved database) must not hand the panel to the first visitor:
  // the setup token from the hosting settings (ADMIN_SETUP_TOKEN) is needed as well
  // once admins exist, only the one-time recovery token (ADMIN_RECOVERY_TOKEN) can add another superadmin here
  const recovering = !(await needsSetup());
  if (recovering) {
    if (!(await recoveryOpen())) return { ok: false, error: "Setup is already done. Log in instead." };
    if (!recoveryTokenOk(parsed.data.token)) return { ok: false, error: "The recovery token is not right. It is ADMIN_RECOVERY_TOKEN in the hosting settings." };
  } else if (!setupTokenOk(parsed.data.token)) return { ok: false, error: "The setup token is not right. It is ADMIN_SETUP_TOKEN in the hosting settings." };

  const hash = await hashPassword(parsed.data.password);
  const fp = recoveryFingerprint();
  const db = getDb();
  const id = await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.adminUsers);
    if (recovering) {
      if (!fp || n === 0) return null;
      const [row] = await tx.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, RECOVERY_KEY));
      const used = (row?.value as { used?: string[] } | undefined)?.used ?? [];
      if (used.includes(fp)) return null;
      const [taken] = await tx.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.email, parsed.data.email));
      if (taken) return "taken" as const;
      await tx.insert(schema.settings).values({ key: RECOVERY_KEY, value: { used: [...used, fp] } })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: { used: [...used, fp] }, updatedAt: new Date() } });
    } else if (n > 0) return null;
    const [row] = await tx.insert(schema.adminUsers).values({ name: parsed.data.name, email: parsed.data.email, passwordHash: hash, isSuperadmin: true }).returning({ id: schema.adminUsers.id });
    return row.id;
  });
  if (id === "taken") return { ok: false, error: "An admin with that email already exists. Use a different email." };
  if (!id) return { ok: false, error: "Setup is already done. Log in instead." };
  await audit({ id, email: parsed.data.email }, recovering ? "admin.recovery" : "admin.setup", parsed.data.email);
  await createSession(id);
  redirect("/admin");
}

/** The login form's answer: `needCode` asks for a code (the email and password were right): from the authenticator app, or the one just emailed. */
export type LoginResult = Result | { ok: false; error: string; needCode: "app" | "email" };

/** Checks a two-step code and uses it up, so the same code can't log in twice. */
async function spendTotpCode(adminId: string, sealed: string | null, code: string) {
  if (!sealed) return false;
  let secret: string;
  try { secret = decryptSecret(sealed); } catch { return false; }
  const [me] = await getDb().select({ last: schema.adminUsers.totpLastStep }).from(schema.adminUsers).where(eq(schema.adminUsers.id, adminId));
  const step = matchTotp(secret, code, me?.last ?? null);
  if (step === null) return false;
  const [used] = await getDb().update(schema.adminUsers).set({ totpLastStep: step })
    .where(and(eq(schema.adminUsers.id, adminId), sql`(${schema.adminUsers.totpLastStep} is null or ${schema.adminUsers.totpLastStep} < ${step})`))
    .returning({ id: schema.adminUsers.id });
  return Boolean(used);
}

export async function login(_: unknown, form: FormData): Promise<LoginResult> {
  const parsed = z.object({ email: Email, password: z.string().min(1).max(200) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Enter your email and password." };
  const { email, password } = parsed.data;
  const where = await clientInfo(), { ip } = where;
  const [user] = await getDb().select().from(schema.adminUsers).where(sql`lower(${schema.adminUsers.email}) = ${email}`).limit(1);
  // a browser this admin has logged in with before counts its own tries: wrong tries by strangers, however many and
  // from wherever (the same office too), can't keep the admin out
  const known = user ? await knownBrowser(user) : null;
  try {
    if (known) await rateLimit(`login:known:${known}`, 10, 600);
    else {
      await rateLimit(`login:ip:${ip}`, 20, 600);
      await rateLimit(`login:ip-email:${sha256(`${ip}|${email}`)}`, 8, 600);
      // password guessing spread over many connections: stopped per email, for new browsers only
      await rateLimit(`login:email:${sha256(email)}`, 20, 600);
      await rateLimit(`login:email-day:${sha256(email)}`, 200, 86400);
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message + (known ? "" : " A browser you have logged in with before may still work.") };
  }

  // same work and the same message whether or not the email exists
  const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid || !user.enabled) {
    if (user) await audit({ id: user.id, email: user.email }, "admin.login_failed", user.email, undefined, { ip });
    return { ok: false, error: "That email and password don't match an active admin." };
  }
  const code = String(form.get("code") ?? "").trim();
  // two-step login: the code from the admin's authenticator app as well
  if (user.totpEnabledAt) {
    if (!code) return { ok: false, error: "Enter the 6-digit code from your authenticator app.", needCode: "app" };
    // per account, wherever the guesses come from: 5 codes per 10 minutes (a known browser counts its own)
    try { await rateLimit(known ? `totp:known:${known}` : `totp:${user.id}`, 5, 600); } catch (e) { return { ok: false, error: (e as Error).message, needCode: "app" }; }
    if (!(await spendTotpCode(user.id, user.totpSecret, code))) {
      await audit({ id: user.id, email: user.email }, "admin.login_failed", user.email, undefined, { ip, reason: "two-step code" });
      return { ok: false, error: "That code is not right or was already used. Wait for the next code and try again.", needCode: "app" };
    }
  } else if (!known && !user.totpExempt) {
    // no authenticator app, and a browser never used before: a stolen password alone must not be enough
    const checked = code && !form.get("again") ? await checkLoginCode(user, code) : "none";
    if (checked === "wrong") {
      await audit({ id: user.id, email: user.email }, "admin.login_failed", user.email, undefined, { ip, reason: "emailed code" });
      return { ok: false, error: "That code is not right. Check the newest email.", needCode: "email" };
    }
    if (checked === "none") {
      let sent: Awaited<ReturnType<typeof sendLoginCode>>;
      try { sent = await sendLoginCode(user, where); } catch (e) { return { ok: false, error: (e as Error).message, needCode: "email" }; }
      if (sent === "failed") return { ok: false, error: "This is a new browser, and the login code could not be emailed. Try again in a minute, or use a browser you have logged in with before." };
      if (sent === "sent") return { ok: false, error: code ? "That code has run out. We emailed you a new one." : "This is a new browser. We emailed you a login code.", needCode: "email" };
    }
  }
  await createSession(user.id);
  await audit({ id: user.id, email: user.email }, "admin.login", user.email, undefined, { ip, ...(known ? {} : { newBrowser: true }) });
  if (!known) after(() => tellNewBrowser(user, where));
  redirect("/admin/my-day"); // it goes on to /admin for someone without daily work
}

export async function logout() {
  await destroySession();
  (await draftMode()).disable();
  redirect("/admin/login");
}

export async function changeOwnPassword(_: unknown, form: FormData): Promise<Result> {
  return act(null, async admin => {
    if (managedLogin(admin)) throw forbidden("Ask a superadmin: they look after this login.");
    const v = z.object({ current: z.string().min(1), password: Password, confirm: z.string() })
      .refine(x => x.password === x.confirm, "The two new passwords don't match.").parse(Object.fromEntries(form));
    await rateLimit(`pwcheck:${admin.id}`, 5, 600);
    const [me] = await getDb().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, admin.id));
    if (!(await verifyPassword(v.current, me.passwordHash))) {
      await audit(admin, "admin.password_check_failed", admin.email, undefined, { where: "change password" });
      throw badRequest("Your current password is not right.");
    }
    if (await verifyPassword(v.password, me.passwordHash)) throw badRequest("Choose a new password, not the one you have now.");
    await getDb().update(schema.adminUsers).set({ passwordHash: await hashPassword(v.password), mustChangePassword: false, updatedAt: new Date() }).where(eq(schema.adminUsers.id, admin.id));
    // sign out every other device
    await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, admin.id));
    await createSession(admin.id);
    await audit(admin, "admin.password_changed", admin.email);
    return {};
  }, { allowWithout2fa: true });
}

/* ---------- Two-step login (an authenticator app on the admin's phone) ---------- */

async function myTotp(adminId: string) {
  const [me] = await getDb().select({ secret: schema.adminUsers.totpSecret, enabledAt: schema.adminUsers.totpEnabledAt })
    .from(schema.adminUsers).where(eq(schema.adminUsers.id, adminId));
  return me;
}

/** Step 1: a new secret for the admin's authenticator app (not switched on until a code from it is confirmed). */
export async function startTwoFactor(password: unknown): Promise<Result<{ secret: string; uri: string }>> {
  return act(null, async admin => {
    if (managedLogin(admin)) throw forbidden("Ask a superadmin: they look after this login.");
    // a starting or reset password was seen by someone else: whoever holds it mustn't be able to tie the account to their phone
    if (admin.mustChangePassword) throw forbidden("Choose your own password first.");
    // the password again: a stolen session alone must not be able to tie the account to the thief's phone
    await rateLimit(`pwcheck:${admin.id}`, 5, 600);
    const [me] = await getDb().select({ hash: schema.adminUsers.passwordHash }).from(schema.adminUsers).where(eq(schema.adminUsers.id, admin.id));
    if (!me || !(await verifyPassword(String(password ?? "").slice(0, 200), me.hash))) {
      await audit(admin, "admin.password_check_failed", admin.email, undefined, { where: "two-step setup" });
      throw badRequest("Your password is not right.");
    }
    if ((await myTotp(admin.id))?.enabledAt) throw badRequest("Two-step login is already on.");
    const secret = newTotpSecret();
    await getDb().update(schema.adminUsers).set({ totpSecret: encryptSecret(secret), totpEnabledAt: null, totpLastStep: null, updatedAt: new Date() })
      .where(eq(schema.adminUsers.id, admin.id));
    return { secret, uri: totpUri(secret, admin.email) };
  }, { allowWithout2fa: true });
}

/** Step 2: a code from the app proves it is set up; two-step login is on, and other devices are logged out. */
export async function confirmTwoFactor(code: unknown): Promise<Result> {
  return act(null, async admin => {
    if (managedLogin(admin)) throw forbidden("Ask a superadmin: they look after this login.");
    if (admin.mustChangePassword) throw forbidden("Choose your own password first.");
    await rateLimit(`totp:${admin.id}`, 10, 600);
    const me = await myTotp(admin.id);
    if (me?.enabledAt) throw badRequest("Two-step login is already on.");
    if (!me?.secret) throw badRequest("Start the setup again.");
    const step = matchTotp(decryptSecret(me.secret), String(code ?? ""), null);
    if (step === null) throw badRequest("That code is not right. Make sure the phone sets its time automatically, then type the newest code.");
    await getDb().update(schema.adminUsers).set({ totpEnabledAt: new Date(), totpLastStep: step, updatedAt: new Date() }).where(eq(schema.adminUsers.id, admin.id));
    // sessions opened without a code end; this one carries on
    await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, admin.id));
    await createSession(admin.id);
    await audit(admin, "admin.2fa_on", admin.email);
    return {};
  }, { allowWithout2fa: true });
}

/** Switches two-step login off for yourself (a current code is needed). Where the site requires it, only a superadmin may. */
export async function disableTwoFactor(code: unknown): Promise<Result> {
  return act(null, async admin => {
    if (managedLogin(admin)) throw forbidden("Ask a superadmin: they look after this login.");
    const required = twoFactorRequired() && !admin.twoFactorExempt;
    if (required && !admin.isSuperadmin) throw badRequest("Two-step login is required on this site. Ask a superadmin to remove it for you.");
    await rateLimit(`totp:${admin.id}`, 10, 600);
    const me = await myTotp(admin.id);
    if (!me?.enabledAt) throw badRequest("Two-step login is already off.");
    if (!(await spendTotpCode(admin.id, me.secret, String(code ?? "")))) throw badRequest("That code is not right or was already used.");
    await getDb().update(schema.adminUsers).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, ...(required ? { totpExempt: true } : {}), updatedAt: new Date() }).where(eq(schema.adminUsers.id, admin.id));
    await audit(admin, "admin.2fa_off", admin.email);
    return {};
  });
}

/** For an admin who lost their phone: switches their two-step login off and logs them out everywhere. */
export async function resetAdminTwoFactor(id: string): Promise<Result> {
  return act("users.manage", async admin => {
    const [user] = await getDb().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, z.uuid().parse(id)));
    if (!user) throw notFound();
    if (user.id === admin.id) throw badRequest("Change your own two-step login under Your account.");
    // a reset plus a password reset is a way to sign in as someone: superadmins only, who can do everything anyway
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can reset someone's two-step login.");
    await assertCanGive(admin, user);
    await getDb().update(schema.adminUsers).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, updatedAt: new Date() }).where(eq(schema.adminUsers.id, id));
    await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, id));
    await revokeKeysOf(id);
    await audit(admin, "admin.2fa_reset", user.email);
    return {};
  });
}

/**
 * Two-step login for one admin, by a superadmin. needed = false: removed, so they log in with email and password only,
 * even where the site requires it of everyone. needed = true: the site's rule applies to them again.
 */
export async function setTwoFactorNeeded(id: unknown, needed: unknown): Promise<Result> {
  return act("users.manage", async admin => {
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can change someone's two-step login.");
    const who = z.uuid().parse(id), on = z.boolean().parse(needed);
    // your own needs a current code, so a borrowed screen can't switch it off
    if (who === admin.id && !on) throw badRequest("Switch off your own two-step login under Your account.");
    const u = schema.adminUsers;
    const [user] = await getDb().update(u)
      .set({ totpExempt: !on, ...(on ? {} : { totpSecret: null, totpEnabledAt: null, totpLastStep: null }), updatedAt: new Date() })
      .where(eq(u.id, who)).returning({ email: u.email });
    if (!user) throw notFound();
    await audit(admin, on ? "admin.2fa_required" : "admin.2fa_removed", user.email);
    return {};
  });
}

/** A reset means the account may be in the wrong hands: the API keys it made stop too. */
async function revokeKeysOf(adminId: string) {
  await getDb().update(schema.apiKeys).set({ revokedAt: new Date() })
    .where(and(eq(schema.apiKeys.createdBy, adminId), isNull(schema.apiKeys.revokedAt)));
}

/* ---------- Website content and images ---------- */

/*
 * Staging. Saving a section stores it as a draft: the live shop keeps showing the published wording,
 * while an admin in preview (draft mode, see /admin/preview) sees the drafts. Publishing copies the draft live.
 * A section that was never published has data = {} (the built-in wording).
 */

/** `next` makes the draft from what is saved now (null = nothing to save). Saves of one section go one after the other. */
async function saveDraft(admin: Admin, section: ContentKey, next: (now: Record<string, unknown>) => Record<string, unknown> | null, action: string) {
  const c = schema.contentSections;
  const saved = await getDb().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`content:${section}`}))`);
    const [row] = await tx.select().from(c).where(eq(c.section, section));
    const before = row?.draft ?? row?.data;
    const value = next(mergeContent({ [section]: before ?? {} })[section] as Record<string, unknown>);
    if (!value) return null;
    await tx.insert(c).values({ section, data: {}, draft: value, updatedBy: admin.id })
      .onConflictDoUpdate({ target: c.section, set: { draft: value, updatedBy: admin.id, updatedAt: new Date() } });
    return { before, value };
  });
  if (saved) await audit(admin, action, section, saved.before, saved.value);
  return Boolean(saved);
}

/** A whole section as typed, over what a colleague may have saved since the form was opened (`was`). */
async function saveTyped(admin: Admin, section: ContentKey, data: unknown, was: unknown): Promise<{ note?: string }> {
  const typed = parseSection(section, data), old = parseSection(section, Was.parse(was));
  const fields = CONTENT[section].fields as Record<string, { label: string }>;
  let others = false;
  await saveDraft(admin, section, now => {
    const m = keepOthers(typed, old, parseSection(section, now), k => `“${fields[k]?.label ?? k}”`);
    others = m.others;
    return m.value;
  }, "content.draft");
  return others ? { note: OTHERS_KEPT } : {};
}

/** Saves a section as a draft (not live until published). */
export async function saveContentSection(section: string, data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("content.edit", async admin => {
    if (!isContentKey(section)) throw notFound("No such section.");
    const kept = await saveTyped(admin, section, data, was);
    updateTag(TAGS.content);
    return kept;
  });
}

/** "Save and make live": saves a section and publishes it, here and (for those who may) on the live website, in one step. */
export async function saveAndPublishContent(section: string, data: unknown, was: unknown): Promise<Result<{ message: string; note?: string }>> {
  return act("content.edit", async admin => {
    if (!isContentKey(section)) throw notFound("No such section.");
    const kept = await saveTyped(admin, section, data, was);
    return { message: await publishedMessage(admin, { sections: await publishDrafts(admin, [section]) }), ...kept };
  });
}

/** Puts the original wording into the draft, to preview and publish like any other change. */
export async function resetContentSection(section: string): Promise<Result> {
  return act("content.edit", async admin => {
    if (!isContentKey(section)) throw notFound("No such section.");
    await saveDraft(admin, section, () => defaultContent()[section] as Record<string, unknown>, "content.reset");
    updateTag(TAGS.content);
    return {};
  });
}

/** Publishes the drafts of these sections (or of every section) here; returns the sections that had one. */
async function publishDrafts(admin: Admin, sections?: string[]): Promise<string[]> {
  const db = getDb();
  const where = sections ? and(isNotNull(schema.contentSections.draft), inArray(schema.contentSections.section, sections)) : isNotNull(schema.contentSections.draft);
  const live = new Map((await db.select().from(schema.contentSections).where(where)).map(r => [r.section, r.data]));
  // one statement copies each draft as it is at that moment, so a draft saved meanwhile is published, never lost
  const rows = await db.update(schema.contentSections)
    .set({ data: sql`${schema.contentSections.draft}`, draft: null, updatedBy: admin.id, updatedAt: new Date() })
    .where(where).returning();
  for (const r of rows) await audit(admin, "content.publish", r.section, live.get(r.section), r.data);
  updateTag(TAGS.content);
  return rows.map(r => r.section);
}

/** Copies what is published here to the live website (everything, or only one part) and has it refresh now. */
async function sendLive(admin: Admin, only?: LivePart) {
  const before = await readLiveSnapshot();
  const snap = await saveLiveSnapshot(admin.name, only);
  await audit(admin, "live.publish", "live website", { publishedAt: before.publishedAt }, { publishedAt: snap.publishedAt });
  return pingLiveSite();
}

/**
 * After "Publish": the live website gets the change straight away, when this admin may send to it. Returns what
 * happened, in words. The change is already published here, so a problem on the way is reported, never thrown.
 */
async function publishedMessage(admin: Admin, only: LivePart): Promise<string> {
  if (!liveSiteUrl()) return "Published. The shop shows it now.";
  if (!can(admin, "live.publish")) return "Published here, but not on the live website yet: a superadmin has to press “Send to live website”.";
  try {
    const ping = await sendLive(admin, only);
    return ping.ok ? "Published. The live website shows it now: reload the page there."
      : `Published, but ${ping.reason}. The live website picks it up by itself within 15 minutes.`;
  } catch (err) {
    log("error", "published, but not sent to the live website", { err: err instanceof Error ? err.stack : String(err) });
    return "Published here, but it could not be sent to the live website. Open Live website and press “Send to live website”.";
  }
}

/** Publishes the drafts of these sections (or of every section), here and on the live website. */
export async function publishContent(sections?: string[]): Promise<Result<{ count: number; message: string }>> {
  return act("content.edit", async admin => {
    if (sections?.some(s => !isContentKey(s))) throw notFound("No such section.");
    const done = await publishDrafts(admin, sections);
    return { count: done.length, message: done.length ? await publishedMessage(admin, { sections: done }) : "There was nothing new to publish." };
  });
}

/** Throws away the unpublished changes of a section; the live wording stays. */
export async function discardContentDraft(section: string): Promise<Result> {
  return act("content.edit", async admin => {
    if (!isContentKey(section)) throw notFound("No such section.");
    const [before] = await getDb().update(schema.contentSections).set({ draft: null, updatedAt: new Date() })
      .where(eq(schema.contentSections.section, section)).returning();
    if (before) await audit(admin, "content.discard", section, undefined, null);
    updateTag(TAGS.content);
    return {};
  });
}

/**
 * Saves what was changed in Visual editor as drafts: colours, moved parts and retyped words ("section.field" keys).
 * Each section is merged over its current draft, so a colleague's edits to the same section are kept; what both changed
 * since the editor was opened (`was`) is refused.
 * Returns the sections that now have a draft, for Publish.
 */
export async function saveVisualEdits(data: unknown): Promise<Result<{ sections: string[]; note?: string }>> {
  return act("content.edit", async admin => {
    const Looks = {
      theme: z.record(z.string(), z.string()).optional(),
      layout: z.record(z.string(), z.unknown()).optional(),
      texts: z.record(z.string().regex(TEXT_KEY).max(80), z.string().max(20000)).optional(),
    };
    const input = z.object({ ...Looks, was: z.object(Looks, { error: "This page is out of date. Reload it and try again." }) }).parse(data);
    const { was } = input, sections = new Set<string>();
    if (input.theme) sections.add("theme");
    if (input.layout) sections.add("layout");
    // words, by "section.field", "section.lines.3" or "section.items.0.field" (src/content/textKeys.ts)
    const words = new Map<string, [string, string][]>();
    for (const [key, value] of Object.entries(input.texts ?? {})) {
      const section = key.split(".")[0];
      if (!isContentKey(section)) throw badRequest("Those words can’t be changed here.");
      words.set(section, [...(words.get(section) ?? []), [key, value]]);
      sections.add(section);
    }
    const saved: string[] = [];
    let others = false;
    for (const section of sections) {
      if (!isContentKey(section)) continue;
      const done = await saveDraft(admin, section, current => {
        let merged = current;
        if (section === "theme") {
          const m = keepOthers(input.theme!, was.theme ?? {}, current, () => "a colour");
          merged = m.value; others ||= m.others;
        }
        if (section === "layout") {
          const m = keepOthers(tidyLayout(input.layout as never), tidyLayout((was.layout ?? {}) as never), (current.elements ?? {}) as Record<string, unknown>, () => "the same part of the page");
          merged = { ...current, elements: m.value }; others ||= m.others;
        }
        const shown = new Map(textEntries(mergeContent({ [section]: current })).map(e => [e.key, e.value]));
        for (const [key, value] of words.get(section) ?? []) {
          if (shown.get(key) !== was.texts?.[key] && shown.get(key) !== value) throw badRequest("Someone else changed the same words meanwhile. Copy what you typed, then reload the page.");
          const r = setTextAt(merged, key, value);
          if (!r) throw badRequest("Those words can’t be changed here.");
          merged = r.values;
        }
        const next = { ...current, ...parseSection(section, merged) };
        return JSON.stringify(next) === JSON.stringify(current) ? null : next;
      }, "content.visual");
      if (done) saved.push(section);
    }
    if (saved.length) updateTag(TAGS.content);
    return others ? { sections: saved, note: OTHERS_KEPT } : { sections: saved };
  });
}

export async function deleteMedia(id: string): Promise<Result> {
  return act("media.manage", async admin => {
    const [row] = await getDb().delete(schema.media).where(eq(schema.media.id, z.uuid().parse(id))).returning({ name: schema.media.name });
    if (!row) throw notFound();
    await audit(admin, "media.delete", id, { name: row.name });
    return {};
  });
}

/* ---------- Prices ---------- */

const PRICE_LABEL: Record<string, string> = {
  gstRate: "the GST", shippingPaise: "the shipping", kitShippingPaise: "the sample kit shipping", dims: "the sizes", quantities: "the quantities",
  tolerance: "the allowance", dispatchDays: "the dispatch time", artworkMaxMb: "the largest artwork file", approvalDays: "the approval days",
  productionDay: "the production day", qualityDay: "the quality check day",
};

/** The price list as typed, over what a colleague may have saved since the form was opened (`was`). */
async function savePriceDraft(admin: Admin, data: unknown, was: unknown): Promise<{ note?: string }> {
  const { perPiece, ...rest } = PricingSchema.parse(data);
  const { perPiece: oldPrices, ...old } = Was.parse(was);
  const key = "pricing_draft", s = schema.settings;
  const { before, value, others } = await getDb().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const [row] = await tx.select().from(s).where(eq(s.key, key));
    const { isSample: _, perPiece: prices, ...now } = (await getPricingForAdmin()).current;
    const m = keepOthers(rest, old, now, k => PRICE_LABEL[k] ?? "the same setting");
    const p = keepOthers(perPiece, Was.parse(oldPrices), prices, () => "the same price");
    const value = PricingSchema.parse({ ...m.value, perPiece: p.value });
    await tx.insert(s).values({ key, value, updatedBy: admin.id })
      .onConflictDoUpdate({ target: s.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
    return { before: row?.value, value, others: m.others || p.others };
  });
  await audit(admin, "pricing_draft.update", key, before, value);
  return others ? { note: OTHERS_KEPT } : {};
}

/** Saves the price list as a draft: quotes in preview use it, the live shop keeps the published list. */
export async function savePricing(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("catalog.edit", async admin => {
    const kept = await savePriceDraft(admin, data, was);
    updateTag(TAGS.pricing);
    return kept;
  });
}

async function publishPriceDraft(admin: Admin) {
  const s = schema.settings;
  // the draft row stays locked until the live list is saved and the draft removed, so a draft saved meanwhile
  // waits and is kept as the next draft instead of being deleted unpublished
  const { before, value } = await getDb().transaction(async tx => {
    const [draft] = await tx.select().from(s).where(eq(s.key, "pricing_draft")).for("update");
    if (!draft) throw badRequest("There are no unpublished price changes.");
    const value = PricingSchema.parse(draft.value);
    const [before] = await tx.select().from(s).where(eq(s.key, "pricing"));
    await tx.insert(s).values({ key: "pricing", value, updatedBy: admin.id })
      .onConflictDoUpdate({ target: s.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
    await tx.delete(s).where(eq(s.key, "pricing_draft"));
    return { before, value };
  });
  await audit(admin, "pricing.update", "pricing", before?.value, value);
  await audit(admin, "pricing.publish", "pricing", undefined, value);
  updateTag(TAGS.pricing);
}

/** "Save and make live" for the price list. */
export async function saveAndPublishPricing(data: unknown, was: unknown): Promise<Result<{ message: string; note?: string }>> {
  return act("catalog.edit", async admin => {
    const kept = await savePriceDraft(admin, data, was);
    await publishPriceDraft(admin);
    return { message: await publishedMessage(admin, { pricing: true }), ...kept };
  });
}

/** Publishes the price draft, here and on the live website. */
export async function publishPricing(): Promise<Result<{ message: string }>> {
  return act("catalog.edit", async admin => {
    await publishPriceDraft(admin);
    return { message: await publishedMessage(admin, { pricing: true }) };
  });
}

/** How many pouches the machines make in a day; null = no limit. The shop follows at once, so it takes the right to change the live website. */
export async function saveMachineCapacity(perDay: unknown): Promise<Result> {
  return act("catalog.edit", async admin => {
    if (!goesLive(admin)) throw forbidden();
    await saveCapacity(CapacityInput.parse(perDay), admin);
    return {};
  });
}

export async function discardPricingDraft(): Promise<Result> {
  return act("catalog.edit", async admin => {
    const [before] = await getDb().delete(schema.settings).where(eq(schema.settings.key, "pricing_draft")).returning();
    if (before) await audit(admin, "pricing.discard", "pricing", before.value, null);
    updateTag(TAGS.pricing);
    return {};
  });
}

/* ---------- Payments & OTP keys ---------- */

export async function saveIntegrations(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("integrations.manage", async admin => {
    const { auditBefore, auditAfter, others } = await oneAtATime("integrations", async tx => {
      const built = await buildIntegrations(IntegrationsInput.parse(data), was), { value } = built;
      await tx.insert(schema.settings).values({ key: "integrations", value, updatedBy: admin.id })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
      return built;
    }).finally(forgetIntegrations);
    await audit(admin, "integrations.update", "integrations", auditBefore, auditAfter); // secrets only as "changed"/"saved"
    return others ? { note: OTHERS_KEPT } : {};
  });
}

/** Checks the saved Razorpay Key Id + Secret with a read-only call. */
export async function testRazorpay(): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async () => {
    const cfg = await getPaymentConfig({ requireEnabled: false });
    if (!cfg) throw badRequest("Save the Razorpay Key Id and Key Secret first.");
    const r = await checkRazorpayKeys(cfg);
    if (!r.ok) throw badRequest(r.httpStatus === 401 ? "Razorpay rejected these keys. Check the Key Id and Key Secret (and that both are from the same mode)." : `Razorpay: ${r.message}`);
    return { message: `Razorpay accepted the ${cfg.keyId.startsWith("rzp_live_") ? "live" : "test"} keys.` };
  });
}

/** Sends a real SMS OTP with the saved OTP keys (uses one SMS credit). */
export async function sendTestOtp(mobile: unknown): Promise<Result<{ txId: string; message: string }>> {
  return act("integrations.manage", async admin => {
    const m = z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number.").parse(mobile);
    await visitorLimit(`otp-test:${admin.id}`, 5, 600);
    const cfg = await getOtpConfig({ requireEnabled: false });
    if (!cfg) throw badRequest("Save the OTP keys first.");
    const r = await sendOtp(cfg, m);
    await audit(admin, "otp.test_send", m, undefined, { ok: r.ok });
    if (!r.ok || !r.txId) throw badRequest(`${cfg.name} didn't send it: ${r.message || `HTTP ${r.httpStatus}`}`);
    return { txId: r.txId, message: `OTP sent to ${m}. Enter it below.` };
  });
}

export async function checkTestOtp(txId: unknown, code: unknown): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async () => {
    const v = z.object({ txId: z.string().min(5).max(1000), code: z.string().regex(/^\d{4,8}$/, "Enter the code from the SMS.") }).parse({ txId, code });
    const cfg = await getOtpConfig({ requireEnabled: false });
    if (!cfg) throw badRequest("Save the OTP keys first.");
    const r = await checkOtp(cfg, v.txId, v.code);
    if (!r.ok) throw badRequest(`The code is wrong or expired: ${r.message}`);
    return { message: `Code verified. ${cfg.name} is working.` };
  });
}

/** Sends a test email to the team's addresses from the saved Google mailbox or Resend key. */
export async function testEmail(): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async admin => {
    await visitorLimit(`email-test:${admin.id}`, 5, 600);
    const cfg = await getEmailConfig({ requireEnabled: false });
    if (!cfg) throw badRequest("Save the SMTP details, app password or API key, and the sender first.");
    if (!cfg.everyone.length) throw badRequest("Add someone in Admin → Team emails first: the test goes to them.");
    // every way is tried on its own, so a backup that doesn't work is found now and not when it is needed
    const results = await Promise.all(cfg.senders.map(async (sender, i) => {
      const name = i ? `${sender.name} (backup)` : sender.name;
      const r = await sendWith(sender, cfg.everyone, {
        subject: `Test email from Pouchwale Mini: ${name}`,
        text: `This is a test sent by ${admin.name} from Admin → Payments, OTP & email, through ${name}. New orders, sample kit requests and artwork will be emailed like this.`,
      });
      log(r.ok ? "info" : "warn", "test email", { sender: name, ok: r.ok, ...(!r.ok && { httpStatus: r.httpStatus, message: r.message }) });
      return { ok: r.ok, line: r.ok ? `${name}: sent.` : `${name}: NOT sent. ${r.message}` };
    }));
    const lines = results.map(r => r.line).join(" ");
    if (results.some(r => !r.ok)) throw badRequest(lines);
    return { message: `${lines} Sent to ${cfg.everyone.join(", ")}. Check the inbox (and spam).` };
  });
}

/* ---------- Who in the team gets which email (Admin → Team emails) ---------- */

export async function saveTeamEmailSettings(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("integrations.manage", async admin => {
    const { before, after, ...kept } = await saveTeamEmails(TeamEmailsInput.parse(data), was, admin.id);
    await audit(admin, "team_emails.update", "integrations", before, after);
    return kept;
  });
}

/** One of the saved emails, with sample details, to the people who get that kind. */
export async function testTeamEmail(kind: unknown): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async admin => {
    const k = z.enum(WORDED).parse(kind);
    await visitorLimit(`email-test:${admin.id}`, 5, 600);
    const cfg = await getEmailConfig({ requireEnabled: false, event: k });
    if (!cfg) throw badRequest(`Set up the sending mailbox in Payments, OTP & email, and tick “${TEAM_EVENT_LABEL[k]}” for someone first.`);
    const mail = fillWording((await getTeamEmails()).wording[k], samplesFor(k));
    const r = await sendEmail(cfg, await teamLook({ subject: `Sample: ${mail.subject}`, text: `This is a sample of the ${TEAM_EMAILS[k].label.replace(/^./, c => (k === "payments" ? c : c.toLowerCase()))}, not a real one.\n\n${mail.text}` }, k, "https://example.com/"));
    if (!r.ok) throw badRequest(`Not sent. ${r.message}`);
    return { message: `Sent to ${cfg.to.join(", ")}. Check the inbox (and spam).` };
  });
}

/* ---------- What customers are emailed (Admin → Customer emails) ---------- */

export async function saveCustomerEmailSettings(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("integrations.manage", async admin => {
    const { before, after: saved, ...kept } = await saveCustomerEmails(CustomerEmailsInput.parse(data), was, admin.id);
    await audit(admin, "customer_emails.update", "integrations", before, saved);
    after(drawEmailPictures);
    return kept;
  });
}

/** One of the saved emails, with sample details, to the admin's own address. */
export async function testCustomerEmail(kind: unknown): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async admin => {
    const k = z.enum(EMAIL_KEYS).parse(kind);
    await visitorLimit(`email-test:${admin.id}`, 10, 600);
    const r = await mailSample(k, admin.email);
    if (!r.ok) throw badRequest(r.error);
    return { message: `Sent to ${admin.email}. Check the inbox (and spam).` };
  });
}

/* ---------- Customer updates on WhatsApp (Admin → Customer updates) ---------- */

export async function saveWhatsAppSettings(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("updates.manage", async admin => {
    const v = WhatsAppInput.parse(data);
    const { before, after: next, ...kept } = await saveWhatsApp(v, was, admin.id);
    await audit(admin, "whatsapp.update", "whatsapp", before, next);
    return kept;
  });
}

/** Asks our WhatsApp bot whether the saved address and key work. Sends nothing. */
export async function checkWhatsAppBot(): Promise<Result<{ message: string }>> {
  return act("updates.manage", async admin => {
    await rateLimit(`whatsapp-check:${admin.id}`, 20, 600);
    return { message: await checkBot() };
  });
}

/** Sends one moment's template, with sample values, to a mobile the admin types (their own). */
export async function testWhatsApp(event: unknown, mobile: unknown): Promise<Result<{ message: string }>> {
  return act("updates.manage", async admin => {
    if (!isUpdateEvent(event)) throw badRequest("Pick a moment to test.");
    const m = z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number.").parse(mobile);
    await rateLimit(`whatsapp-test:${admin.id}`, 10, 600);
    await audit(admin, "whatsapp.test_send", m, undefined, { event });
    return { message: await sendTestUpdate(event, m) };
  });
}

/** Sends (or sends again) one update about an order now, even if that moment is switched off for automatic sending. */
export async function sendCustomerUpdate(orderId: unknown, event: unknown, channel: unknown = "whatsapp"): Promise<Result<{ message: string }>> {
  return act("orders.update", async admin => {
    if (!isUpdateEvent(event)) throw badRequest("Pick which update to send.");
    const id = z.uuid().parse(orderId);
    await rateLimit(`whatsapp-send:${admin.id}`, 30, 600);
    const byEmail = channel === "email";
    const r = byEmail ? await mailCustomerNow(event, id, admin.id) : await notifyCustomer(event, id, {}, { force: true, actorId: admin.id });
    if (!r.ok) throw badRequest(r.error);
    return { message: byEmail ? "Sent by email." : "note" in r && typeof r.note === "string" ? r.note : "Sent on WhatsApp." };
  });
}

/* ---------- Orders, enquiries and customers ---------- */

/** Sends the customer's artwork to the designer: every variant that isn't with them yet. */
export async function routeArtwork(orderId: string, data: unknown): Promise<Result> {
  return act(ARTWORK_PERMS, async admin => {
    const v = z.object({ note: z.string().trim().max(1000, "Keep the note under 1,000 characters."), seen: z.number().int().min(0), designerId: z.uuid("Choose a designer.") }).parse(data);
    const { order, slots } = await sendToDesigner(orderId, v, admin);
    const link = await adminLink(`/admin/artwork/${order.code}`);
    after(() => tellDesigner(order, slots, v.note, link));
    return {};
  });
}

/** Gives an order that is already with the designer to another one. */
export async function giveToDesigner(orderId: string, designerId: unknown): Promise<Result<{ message: string }>> {
  return act(ARTWORK_PERMS, async admin => {
    const r = await changeDesigner(orderId, z.uuid("Choose a designer.").parse(designerId), admin);
    const link = await adminLink(`/admin/artwork/${r.order.code}`);
    if (r.changed) after(() => tellNewDesigner(r.order, link));
    return { message: r.changed ? `${r.name} is the designer now.` : `${r.name} already is the designer.` };
  });
}

/** A message to the customer, from the order's designer or the artwork manager. */
export async function sendOrderChat(orderId: string, text: unknown, key: unknown): Promise<Result<{ chat: ChatView }>> {
  return act(DESIGN_PERMS, async admin => ({ chat: await teamSays(orderId, text, key, admin) }));
}

/** Asks the customer for a new file: they see the note in Your orders and can upload again. */
export async function askArtworkChanges(orderId: string, note: unknown, slots: unknown = null): Promise<Result> {
  return act(ARTWORK_PERMS, async admin => {
    const n = z.string().trim().min(5, "Tell the customer what to change.").max(1000, "Keep it under 1,000 characters.").parse(note);
    const only = z.array(z.number().int().min(1).max(500)).min(1, "Pick at least one variant.").nullable().parse(slots);
    const r = await askNewFile(orderId, n, only, admin);
    after(() => tellCustomer("artworkChanges", r.id, { note: r.note }, { actorId: admin.id }));
    return {};
  });
}

/** The designer's version: where its pieces go (PUT /api/v1/admin/proof/:fileId/:part). */
export async function startDesignUpload(input: unknown): Promise<Result<Awaited<ReturnType<typeof startProof>>>> {
  return act(DESIGN_PERMS, admin => startProof(ProofStart.parse(input), admin));
}

/** The designer's version has arrived: the customer can look at it and approve it. They are told once every variant is ready. */
export async function finishDesignUpload(orderId: string, fileIds: unknown, previewIds: unknown): Promise<Result<{ message: string }>> {
  return act(DESIGN_PERMS, async admin => {
    const ids = z.array(z.uuid()).min(1).max(6);
    const r = await finishProof(z.uuid().parse(orderId), ids.parse(fileIds), ids.parse(previewIds), admin);
    if (r.ready) after(() => tellCustomer("artworkToApprove", r.id, {}, { actorId: admin.id }));
    return { message: r.ready ? "Sent. The customer can approve it in Your orders now." : "Sent. The customer is told once the other variants are ready too." };
  });
}

/** Writes down an approval the customer gave by phone or WhatsApp (only when switched on in Production setup). */
export async function recordCustomerApproval(orderId: string, data: unknown): Promise<Result<{ message: string }>> {
  return act("orders.update", async admin => {
    const v = z.object({ slot: z.number().int().min(1), version: z.number().int().min(1), how: z.string().trim().min(5, "Write how and when the customer approved it.").max(300) }).parse(data);
    const done = await recordApproval(orderId, v.slot, v.version, v.how, admin);
    const link = await adminLink(`/admin/purchase-orders/${done.order.code}`);
    after(() => tellNewPo(done.jobId, link));
    after(() => tellDesignerApproved(done.jobId));
    after(() => tellApproved(done, admin.email));
    if (done.all) after(() => tellCustomer("artworkApproved", done.order.id, { note: "" }, { actorId: admin.id }));
    return { message: `Approval recorded. Item code ${done.itemCode}, PO ${done.po}.` };
  });
}

/* ---------- Production ---------- */

export async function finishJobStage(jobId: string, stage: unknown, data: unknown): Promise<Result<{ message: string }>> {
  if (!isStage(stage)) return { ok: false, error: "No such stage." };
  return act(stagePerm(stage), async admin => {
    const v = z.object({ note: z.string().trim().max(300), courier: z.string().trim().max(300).optional(), awb: z.string().trim().max(300).optional(), seen: z.string().max(4000).optional() }).parse(data);
    const r = await finishStage(jobId, stage, v, admin);
    const soon = "will be shared soon";
    // no AWB number yet: say so, instead of leaving a gap. Entering it later sends the message again (updateOrder)
    const extra: Record<string, string> = r.event === "dispatched" && !r.awb ? { awb: soon, ...(!r.courier && { courier: soon }) } : {};
    if (r.event) { const event = r.event; after(() => tellCustomer(event, r.orderId, extra, { actorId: admin.id })); }
    if (r.to !== "done") { const next = r.to; after(() => tellStage(r.jobId, next, { note: v.note, by: admin.email })); }
    if (r.event === "dispatched") after(() => tellSales(r.orderId, "dispatched", admin.email));
    // the invoice travels with the goods, so its draft is made as soon as every variant is made
    if (stage === "pouching") after(() => draftWhenReady(r.orderId));
    return { message: r.to === "done" ? (r.event ? "Done. The order is dispatched, and the customer is told." : "Done. The customer is told once every variant has left.") : `Done. It is now in ${STAGE_LABEL[r.to]}.` };
  });
}

/** Dispatch adds a missing AWB number or corrects a wrong one: if the order has left, the customer is told again, now with the right number. */
export async function setDispatchAwb(jobId: string, data: unknown): Promise<Result<{ message: string }>> {
  return act(stagePerm("dispatch"), async admin => {
    const v = z.object({ courier: z.string().trim().min(1, "Enter the courier.").max(300), awb: z.string().trim().min(1, "Enter the AWB number.").max(300), was: z.object({ courier: z.string(), awb: z.string() }) }).parse(data);
    const { orderId, left } = await setAwb(jobId, v, admin);
    if (left) after(() => tellCustomer("dispatched", orderId, {}, { actorId: admin.id }));
    return { message: left ? "Saved. The customer gets the number." : "Saved. The customer is told once every variant has left." };
  });
}

export async function undoJobStage(jobId: string, stage: unknown): Promise<Result> {
  if (!isStage(stage)) return { ok: false, error: "No such stage." };
  return act(stagePerm(stage), async admin => { await undoStage(jobId, stage, admin); after(() => tellNotReady(jobId, stage, admin.email)); return {}; });
}

export async function saveProductionSetup(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("catalog.edit", admin => saveSetup(SetupInput.parse(data), was, admin));
}

/** The daily targets on My day. */
export async function saveDailyTargets(data: unknown, was: unknown): Promise<Result<{ message: string; note?: string }>> {
  return act("users.manage", async admin => ({ message: "Targets saved.", ...(await saveTargets(TargetsInput.parse(data), was, admin)) }));
}

/** Saves the values typed on one PO: its layers, and the boxes of its PDF. */
export async function savePoSheet(jobId: string, data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("po.manage", admin => savePoSheetHere(z.uuid().parse(jobId), PoSheetInput.parse(data), was, admin));
}

/** Gives one PO today's layers and fixed values from Production setup. */
export async function takePoSetup(jobId: string): Promise<Result> {
  return act("po.manage", async admin => { await refreshPoSetup(z.uuid().parse(jobId), admin); return {}; });
}

/** Emails one PO again to operations (Admin → Team emails: New PO). */
export async function resendPo(jobId: string): Promise<Result<{ message: string }>> {
  return act("po.manage", async admin => {
    const v = await jobView(z.uuid().parse(jobId));
    if (!v?.po) throw notFound("No such PO.");
    const r = await tellNewPo(v.id, await adminLink(`/admin/purchase-orders/${v.order.code}`));
    if (!r.ok) throw badRequest(r.message);
    await audit(admin, "po.resend", v.po);
    return { message: r.message };
  });
}

export async function updateOrder(id: string, data: unknown): Promise<Result> {
  return act("orders.update", async admin => {
    const v = z.object({
      status: z.enum(ORDER_STATUSES),
      // the status the form was opened with: a change made meanwhile (approve, ask for changes, cancel) is never undone
      expectedStatus: z.enum(ORDER_STATUSES),
      courier: z.string().trim().max(300),
      awb: z.string().trim().max(300),
      internalNotes: z.string().max(5000),
      note: z.string().trim().max(500).optional(),
      // what the form was opened with: only what was changed in it is saved
      was: z.object({ courier: z.string(), awb: z.string(), internalNotes: z.string() }),
    }).parse(data);
    const db = getDb();
    await db.transaction(async tx => {
      const [before] = await tx.select().from(schema.orders).where(eq(schema.orders.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound("No such order.");
      // Dispatch or a colleague may have written something since: what was not touched in the form stays as it is now
      const kept = (k: "courier" | "awb" | "internalNotes") => {
        const now = before[k] ?? "", was = v.was[k].trim(), typed = v[k].trim();
        if (typed === was || typed === now.trim()) return now;
        if (now.trim() !== was) throw badRequest("This order changed. Reload the page.");
        return v[k];
      };
      const courier = kept("courier"), awb = kept("awb"), internalNotes = kept("internalNotes");
      // the status changes only when it was picked in the form; a courier or AWB number typed while the order moved on by
      // itself is still saved
      if (v.status !== v.expectedStatus && before.status !== v.expectedStatus) throw badRequest("This order changed. Reload the page.");
      let status = v.status !== v.expectedStatus ? v.status : before.status;
      const jobs = [...(await jobsBySlot(before.id, tx)).values()];
      if (status !== before.status && status !== "cancelled" && jobs.length) {
        // its variants say where it stands (designer, customer, the five stages); by hand it can only become delivered
        const real = orderStatusOf(jobs, designsOf(before.items).length);
        if (before.status === "cancelled") status = real;
        else if (!(real === "dispatched" && (status === "delivered" || status === "dispatched"))) throw badRequest("This order moves on by itself, as its variants are approved and marked done in Production. Once it is dispatched you can set it to Delivered.");
      } else if (status !== before.status && rankOf(status) >= 2 && (["placed", "artwork_pending"].includes(before.status) || (before.status === "cancelled" && !before.dispatchDueAt))) {
        // (a cancelled order that was never approved either)
        throw badRequest("The customer approves our design first. Send the artwork to the designer in the Artwork section.");
      }
      if (status !== before.status && status === "cancelled") throw badRequest("Use Cancel order below to cancel: it also withdraws unpaid payment requests.");
      if (status !== before.status && status === "artwork_approved" && !jobs.length) throw badRequest("An order becomes approved when the customer approves our design of every variant.");
      // moved back or reopened by hand: the automatic steps wait, or they would undo it a few minutes later
      const back = status !== before.status && rankOf(status) >= 1 && rankOf(status) <= 3 && (rankOf(before.status) === 0 || rankOf(status) < rankOf(before.status));
      const hold = back && !before.autoHeldAt && !!before.autoDispatchAt;
      await tx.update(schema.orders).set({ status, courier: courier || null, awb: awb || null, internalNotes, updatedAt: new Date(), ...(hold && { autoHeldAt: new Date() }) })
        .where(eq(schema.orders.id, id));
      if (before.status !== status || v.note) {
        await tx.insert(schema.orderEvents).values({ orderId: id, status, note: v.note ?? "", actorId: admin.id });
      }
      if (hold) await tx.insert(schema.orderEvents).values({ orderId: id, status, note: "Automatic steps on hold: the order was moved by hand", actorId: admin.id });
      await audit(admin, "order.update", before.code,
        { status: before.status, courier: before.courier, awb: before.awb, internalNotes: before.internalNotes },
        { status, courier, awb, internalNotes });
      // a new status that has a customer update (Admin → Customer updates) sends it once the change is saved
      // and the AWB number of an order that has left goes out as soon as it is entered or corrected
      const parcel = awb && (awb !== (before.awb ?? "") || courier !== (before.courier ?? ""));
      const event = before.status !== status || (status === "dispatched" && parcel) ? STATUS_EVENT[status] : undefined;
      if (isCustomerEmail(event)) after(() => tellCustomer(event, id, { note: v.note ?? "" }, { actorId: admin.id }));
      if (before.status === "cancelled" && status !== "cancelled") after(() => tellWorkers(before, { open: true }, admin));
      else if (before.status !== status && (status === "dispatched" || status === "delivered")) after(() => tellSales(id, status, admin.email));
    });
    return {};
  });
}

/** Hold stops the automatic steps of one order. Continue moves the steps still to come later by the time it stood still. */
export async function holdOrder(id: string, hold: unknown): Promise<Result<{ message: string }>> {
  return act("orders.update", async admin => {
    const on = z.boolean().parse(hold);
    return getDb().transaction(async tx => {
      const o = schema.orders, now = new Date();
      const [before] = await tx.select().from(o).where(eq(o.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound("No such order.");
      if (!stepsLeft(before).length || !!before.autoHeldAt === on) throw badRequest("This order changed. Reload the page.");
      if (before.timerStoppedAt) throw badRequest("The timer of this order is stopped. Press Start again in Dispatch timer.");
      const plan = on ? {} : planAfterHold(before, now, await getClosed(tx));
      await tx.update(o).set({ ...plan, autoHeldAt: on ? now : null, updatedAt: now }).where(eq(o.id, before.id));
      const next = stepsLeft({ ...before, ...plan })[0];
      const message = on ? "On hold. The order stays where it is." : `The order moves by itself again. Next step: ${fmtDate(next.when)}.`;
      await tx.insert(schema.orderEvents).values({ orderId: before.id, status: before.status, note: on ? "Automatic steps put on hold" : `Automatic steps continue, next on ${fmtDate(next.when)}`, actorId: admin.id });
      await audit(admin, on ? "order.hold" : "order.continue", before.code, { heldAt: before.autoHeldAt }, { ...plan });
      return { message };
    });
  });
}

/** Stops the dispatch timer of one order, or starts it again: the date moves by the working days it stood still. */
export async function switchTimer(id: string, on: unknown, reason?: unknown): Promise<Result<{ message: string }>> {
  return act("orders.update", admin => (z.boolean().parse(on) ? startTimer(admin, id) : stopTimer(admin, id, reason)));
}
export async function setDispatchDate(id: string, data: unknown): Promise<Result<{ message: string }>> {
  return act("orders.update", admin => setDispatchDateHere(admin, id, data));
}
/** Without `sure` nothing is saved when orders would move: they are listed first. */
export async function saveHolidays(data: unknown): Promise<Result<{ message: string; moves: OrderMove[]; saved: boolean }>> {
  return act("orders.update", admin => saveHolidaysHere(admin, data));
}

/**
 * Cancels an order with a reason the team keeps in the history. Unpaid extra-payment requests on it are withdrawn.
 * No money is moved here: a paid order is refunded from the Razorpay dashboard.
 */
export async function cancelOrder(id: string, data: unknown): Promise<Result> {
  return act("orders.update", async admin => {
    const orders = await adminLink("/admin/orders");
    const v = z.object({ reason: z.string().trim().min(3, "Write why the order is cancelled.").max(500) }).parse(data);
    await getDb().transaction(async tx => {
      const [before] = await tx.select().from(schema.orders).where(eq(schema.orders.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound("No such order.");
      if (before.status === "cancelled") throw badRequest("This order is already cancelled.");
      await tx.update(schema.orders).set({ status: "cancelled", updatedAt: new Date() }).where(eq(schema.orders.id, id));
      await tx.insert(schema.orderEvents).values({ orderId: id, status: "cancelled", note: `Cancelled by the team: ${v.reason}`, actorId: admin.id });
      const r = schema.paymentRequests;
      const withdrawn = await tx.update(r).set({ status: "cancelled", updatedAt: new Date() })
        .where(and(eq(r.orderId, id), eq(r.status, "open"))).returning({ code: r.code });
      await audit(admin, "order.cancel", before.code, { status: before.status },
        { status: "cancelled", reason: v.reason, withdrawnRequests: withdrawn.map(w => w.code) });
      after(() => tellCustomer("cancelled", id, { note: v.reason }, { actorId: admin.id }));
      after(() => tellCreditNeeded(id, `Order ${before.code} was cancelled: ${v.reason}`));
      // the team hears only about orders it was told of: not a checkout that was never paid
      if (before.paymentStatus === "paid" || before.paymentStatus === "demo_unpaid") {
        after(() => tellTeam("orders", cancelledMail(before, v.reason, admin.name || admin.email, orders && `${orders}/${before.code}`), id));
        after(() => tellWorkers(before, { cancelled: v.reason }, admin));
      }
    });
    return {};
  });
}

/* ---------- Item codes and purchase orders ---------- */

/** Enters, changes or (with an empty number) removes the PO of an order. One PO for all its item codes. */
export async function savePurchaseOrder(orderId: string, data: unknown): Promise<Result> {
  return act("po.manage", async admin => {
    const v = z.object({
      number: z.string().trim().max(60), date: z.string().trim(), note: z.string().trim().max(500),
      // the PO number the form was opened with: one entered by someone else meanwhile is never overwritten
      before: z.string(),
    }).parse(data);
    if (v.number && !z.iso.date().safeParse(v.date).success) throw badRequest("Pick the PO date.");
    const o = schema.orders;
    try {
      await getDb().transaction(async tx => {
        const [order] = await tx.select().from(o).where(eq(o.id, z.uuid().parse(orderId))).for("update");
        if (!order) throw notFound("No such order.");
        if ((order.poNumber ?? "") !== v.before) throw badRequest("Someone else changed this PO. Reload the page.");
        if (order.status === "cancelled") throw badRequest("This order is cancelled, so it needs no PO.");
        if (!["paid", "demo_unpaid"].includes(order.paymentStatus)) throw badRequest("This order isn’t paid yet.");
        if (!v.number && !order.poNumber) throw badRequest("Enter the PO number.");
        const set = v.number ? { poNumber: v.number, poDate: v.date, poNote: v.note, poSavedAt: new Date(), poSavedBy: admin.id }
          : { poNumber: null, poDate: null, poNote: "", poSavedAt: null, poSavedBy: null };
        await tx.update(o).set({ ...set, updatedAt: new Date() }).where(eq(o.id, order.id));
        if ((order.poNumber ?? "") !== v.number) {
          await tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, actorId: admin.id,
            note: !v.number ? `PO ${order.poNumber} removed` : order.poNumber ? `PO changed from ${order.poNumber} to ${v.number}` : `PO ${v.number} entered` });
        }
        await audit(admin, "order.po", order.code, { number: order.poNumber, date: order.poDate, note: order.poNote }, { number: v.number || null, date: v.number ? v.date : null, note: v.number ? v.note : "" });
      });
    } catch (e) {
      const all = `${e} ${(e as { cause?: unknown }).cause ?? ""}`;
      if (!all.includes("orders_po_number_uq")) throw e;
      const [other] = await getDb().select({ code: o.code }).from(o).where(sql`lower(${o.poNumber}) = ${v.number.toLowerCase()}`).limit(1);
      throw conflict(`PO ${v.number} is already on order ${other?.code ?? "another order"}. Each order has its own PO.`);
    }
    return {};
  });
}

/** Gives an order from before item codes existed its codes: the next numbers, like a new order. */
export async function giveItemCodes(orderId: string): Promise<Result> {
  return act("orders.update", async admin => {
    await getDb().transaction(async tx => {
      const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, z.uuid().parse(orderId))).for("update");
      if (!order) throw notFound("No such order.");
      if (order.status === "cancelled" || !["paid", "demo_unpaid"].includes(order.paymentStatus)) throw badRequest("Only a paid order that is not cancelled gets item codes.");
      if (["placed", "artwork_pending"].includes(order.status)) throw badRequest("Item codes are given when the customer approves the design.");
      await assignItemCodes(tx, order);
      await audit(admin, "order.item_codes", order.code);
    });
    return {};
  });
}

/** Admin → Codes: the format of new order numbers or sample kit numbers, and the next number. */
export async function saveOrderCodes(kind: unknown, data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("catalog.edit", async admin => {
    const k = z.enum(["order", "kit"]).parse(kind);
    const v = z.object({ format: z.string().trim(), digits: z.number(), next: z.number() }).parse(data);
    const { before, after: saved, ...kept } = await saveCodeFormat(k, v, was, admin.id);
    await audit(admin, k === "order" ? "order_codes.update" : "kit_codes.update", "codes", before, saved);
    return kept;
  });
}

/** Admin → Codes: the format of new item codes and the next number. Codes already given stay as they are. */
export async function saveItemCodes(data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("catalog.edit", async admin => {
    const v = z.object({ format: z.string().trim(), digits: z.number(), next: z.number() }).parse(data);
    const { before, after: saved, ...kept } = await saveItemCodeFormat(v, was, admin.id);
    await audit(admin, "item_codes.update", "item_codes", before, saved);
    return kept;
  });
}

/** Changes who the order is for and where it goes. A new mobile moves the order to that customer (made if new). */
export async function updateOrderDetails(id: string, data: unknown): Promise<Result> {
  return act("orders.update", async admin => {
    const v = z.object({
      contactName: z.string().trim().min(2, "Enter the name or brand name.").max(160),
      mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number starting with 6, 7, 8 or 9."),
      email: z.union([z.literal(""), z.email("Enter a valid email address.").max(200)]),
      address: z.string().trim().min(10, "Enter the full address (at least 10 characters).").max(600),
      city: z.string().trim().min(2, "Enter the city.").max(120),
      pincode: z.string().trim().regex(/^\d{6}$/, "Enter a 6-digit pincode."),
      gstin: z.string().trim().toUpperCase().refine(s => s === "" || isValidGstin(s), "That GST number isn't valid."),
    }).parse(data);
    // what the form was opened with: the customer may have changed the address in Your orders since
    const was = z.object({ was: z.record(z.string(), z.string()) }).parse(data).was;
    const before = await getDb().transaction(async tx => {
      const [before] = await tx.select().from(schema.orders).where(eq(schema.orders.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound("No such order.");
      const old = { contactName: before.contactName, mobile: before.mobile, email: before.email ?? "", address: before.address, city: before.city, pincode: before.pincode, gstin: before.gstin ?? "" };
      for (const k of Object.keys(old) as (keyof typeof old)[]) {
        if (old[k] === was[k] || old[k] === v[k]) continue;
        if (v[k] !== was[k]?.trim()) throw badRequest("This order changed. Reload the page.");
        v[k] = old[k];
      }
      const changed = (Object.keys(old) as (keyof typeof old)[]).filter(k => old[k] !== v[k]);
      if (!changed.length) throw badRequest("Nothing was changed.");
      const customerId = v.mobile !== before.mobile ? await upsertCustomer(tx, v.mobile, v.contactName, "order") : before.customerId;
      await tx.update(schema.orders).set({ ...v, email: v.email || null, gstin: v.gstin || null, customerId, updatedAt: new Date() }).where(eq(schema.orders.id, id));
      const LABEL = { contactName: "name", mobile: "mobile", email: "email", address: "address", city: "city", pincode: "pincode", gstin: "GST number" };
      await tx.insert(schema.orderEvents).values({ orderId: id, status: before.status, note: `${DETAILS_CHANGED}: ${changed.map(k => LABEL[k]).join(", ")}`, actorId: admin.id });
      await audit(admin, "order.details", before.code, Object.fromEntries(changed.map(k => [k, old[k]])), Object.fromEntries(changed.map(k => [k, v[k]])));
      return before;
    });
    const from = addressLine(before);
    if (from !== addressLine(v)) after(() => mailAddressChanged(before, from, { actorId: admin.id }));
    after(() => tellDispatchAddress(before, before, v, [admin.email]));
    return {};
  });
}

/**
 * Asks the customer to pay an extra amount on an order (for example the extra pieces made within ±tolerance).
 * The customer sees it in "Your orders" on the shop and pays it there with Razorpay.
 */
export async function createPaymentRequest(orderId: string, data: unknown): Promise<Result<{ code: string }>> {
  return act("orders.update", async admin => {
    const v = z.object({
      amount: z.number({ error: "Enter the amount in rupees." }).int().min(100, "The amount is at least ₹1.").max(100_000_000, "That amount is too large."),
      reason: z.string().trim().min(3, "Say what the payment is for.").max(300, "Keep the reason under 300 characters."),
      extraPieces: z.number().int().min(1).max(1_000_000).nullable(),
    }).parse(data);
    const db = getDb();
    const [order] = await db.select({ id: schema.orders.id, code: schema.orders.code, status: schema.orders.status })
      .from(schema.orders).where(eq(schema.orders.id, z.uuid().parse(orderId))).limit(1);
    if (!order) throw notFound("No such order.");
    if (order.status === "cancelled") throw badRequest("This order is cancelled.");
    const code = newRequestCode();
    await db.transaction(async tx => {
      await tx.insert(schema.paymentRequests).values({ code, orderId: order.id, amount: v.amount, reason: v.reason, extraPieces: v.extraPieces, createdBy: admin.id });
      await tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: `Asked the customer to pay ${(v.amount / 100).toLocaleString("en-IN")} rupees (${code}): ${v.reason}`, actorId: admin.id });
    });
    await audit(admin, "payment_request.create", order.code, undefined, { code, ...v });
    after(() => tellCustomer("paymentRequest", order.id, { amount: inr(v.amount), reason: v.reason }, { actorId: admin.id }));
    return { code };
  });
}

/** Withdraws a request the customer hasn't paid. */
export async function cancelPaymentRequest(id: string): Promise<Result> {
  return act("orders.update", async admin => {
    const r = schema.paymentRequests;
    const [req] = await getDb().update(r).set({ status: "cancelled", updatedAt: new Date() })
      .where(and(eq(r.id, z.uuid().parse(id)), eq(r.status, "open"))).returning();
    if (!req) throw badRequest("Only an unpaid request can be withdrawn.");
    await audit(admin, "payment_request.cancel", req.code, { status: "open" }, { status: "cancelled" });
    return {};
  });
}

/**
 * What a form saves when a colleague may have saved since it was opened: a field that was not touched stays as it is now,
 * and one that both changed is refused, so nobody's text is lost.
 */
function mergeTyped<T extends Record<string, string>>(typed: T, was: Record<keyof T, string>, now: T): T {
  const out = { ...now };
  for (const k of Object.keys(now) as (keyof T)[]) {
    if (typed[k] === was[k] || typed[k] === now[k]) continue;
    if (now[k] !== was[k]) throw badRequest("Someone else changed this meanwhile. Copy what you typed, then reload the page.");
    out[k] = typed[k];
  }
  return out;
}

/** A sample kit request. A kit marked sent, or whose courier or tracking number is corrected after that, emails the customer. */
export async function updateLead(id: string, data: unknown): Promise<Result> {
  return act("leads.update", async admin => {
    const v = z.object({
      status: z.enum(LEAD_STATUSES), internalNotes: z.string().max(5000), courier: z.string().trim().max(300), awb: z.string().trim().max(300),
      was: z.object({ status: z.string(), internalNotes: z.string(), courier: z.string(), awb: z.string() }),
    }).parse(data);
    const l = schema.leads;
    await getDb().transaction(async tx => {
      const [before] = await tx.select().from(l).where(eq(l.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound();
      const old = { status: before.status, internalNotes: before.internalNotes, courier: before.courier ?? "", awb: before.awb ?? "" };
      const next = mergeTyped({ status: v.status, internalNotes: v.internalNotes, courier: v.courier, awb: v.awb }, v.was, old);
      const nowSent = next.status === "sent" && old.status !== "sent";
      if (nowSent && before.kind !== "sampleKit") throw badRequest("Only a sample kit can be marked sent.");
      if (nowSent && before.paymentStatus === "pending") throw badRequest("The shipping of this kit is not paid yet, so it can't be marked sent.");
      const missing = next.status === "sent" ? parcelProblem(next.courier, next.awb) : null;
      if (missing) throw badRequest(missing);
      await tx.update(l).set({ ...next, courier: next.courier || null, awb: next.awb || null, ...(nowSent && { sentAt: new Date() }), updatedAt: new Date() }).where(eq(l.id, before.id));
      await audit(admin, "lead.update", before.ref, old, next);
      if (nowSent || (next.status === "sent" && (next.courier !== old.courier || next.awb !== old.awb))) after(() => mailKitSent(before.id, admin.id));
    });
    return {};
  });
}

export async function updateCustomer(id: string, data: unknown): Promise<Result> {
  return act("customers.update", async admin => {
    const v = z.object({
      name: z.string().trim().max(160), email: z.union([z.literal(""), z.email().max(200)]), notes: z.string().max(5000),
      was: z.object({ name: z.string(), email: z.string(), notes: z.string() }),
    }).parse(data);
    const c = schema.customers;
    await getDb().transaction(async tx => {
      const [before] = await tx.select().from(c).where(eq(c.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound();
      const old = { name: before.name ?? "", email: before.email ?? "", notes: before.notes ?? "" };
      const next = mergeTyped({ name: v.name, email: v.email, notes: v.notes }, v.was, old);
      await tx.update(c).set({ name: next.name || null, email: next.email || null, notes: next.notes, updatedAt: new Date() }).where(eq(c.id, before.id));
      await audit(admin, "customer.update", before.mobile, old, next);
    });
    return {};
  });
}

/** Admin → Customers: the customer journey on or off, and after how many days somebody counts as inactive. */
export async function saveJourney(data: unknown): Promise<Result> {
  return act("customers.update", async admin => { await saveJourneySettings(admin, data); return {}; });
}

/** Ends every login of this customer on Your orders (a lost phone, a shared device, anything odd). */
export async function signOutCustomer(id: string): Promise<Result> {
  return act("customers.update", async admin => {
    const [c] = await getDb().select({ mobile: schema.customers.mobile }).from(schema.customers).where(eq(schema.customers.id, z.uuid().parse(id)));
    if (!c) throw notFound();
    const ended = await endAllCustomerSessions(c.mobile, admin.id);
    await audit(admin, "customer.signout", c.mobile, undefined, { ended });
    revalidatePath(`/admin/customers/${id}`);
    return {};
  });
}

/* ---------- Admins and roles ---------- */

const Perms = z.array(z.string()).transform(list => ALL_PERMISSIONS.filter(p => list.includes(p)));
/** One person's own access; null = the same as their role. */
const OwnAccess = Perms.nullable().default(null);

/**
 * Keeps an admin from handing out more power than they have: a role may be given (or someone with that access changed,
 * reset or signed in for) only by a superadmin, or by an admin who already holds every permission in it. Without this,
 * an admin with "users.manage" could give themselves any role, or reset a stronger admin's password and log in as them.
 */
async function assertCanGive(admin: Admin, u: { roleId: string | null; permissions: string[] | null }) {
  if (admin.isSuperadmin) return;
  const [role] = u.roleId ? await getDb().select({ permissions: schema.roles.permissions }).from(schema.roles).where(eq(schema.roles.id, u.roleId)) : [];
  if (u.roleId && !role) throw notFound("That role no longer exists.");
  if (accessOf({ ...u, isSuperadmin: false }, role).some(p => !admin.permissions.includes(p))) {
    throw forbidden("That access can do things you can't. Only a superadmin can give it or change its admins.");
  }
}
/** Roles and one person's ticks decide what an admin can do: a superadmin's job alone. */
const assertMayTick = (admin: Admin) => { if (!admin.isSuperadmin) throw forbidden("Only a superadmin can tick what one person can do."); };

/** The unique rule of the database a save ran into (drizzle keeps the database's own error as the cause). */
const brokenRule = (e: unknown) => (e as { cause?: { constraint?: string } }).cause?.constraint;

async function superadminCount(excludeId?: string) {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.adminUsers)
    .where(and(eq(schema.adminUsers.isSuperadmin, true), eq(schema.adminUsers.enabled, true), excludeId ? ne(schema.adminUsers.id, excludeId) : undefined));
  return n;
}

/**
 * The password for someone else's login. Typed by a superadmin: it is theirs to keep. Nothing typed: a one-time
 * password, returned to be shown once, which its owner must change after logging in.
 */
async function passwordFor(admin: Admin, typed: unknown) {
  const own = Password.optional().parse(typed || undefined);
  if (own && !admin.isSuperadmin) throw forbidden("Only a superadmin can choose someone's password.");
  const password = own ?? randomToken(9);
  return { password: own ? null : password, save: { passwordHash: await hashPassword(password), mustChangePassword: !own } };
}

/** `password` in the answer: the one-time password, or null when a superadmin typed one. */
export async function createAdminUser(data: unknown, typed?: unknown): Promise<Result<{ password: string | null }>> {
  return act("users.manage", async admin => {
    const v = z.object({ name: Name, email: Email, roleId: z.uuid().nullable(), permissions: OwnAccess, isSuperadmin: z.boolean() }).parse(data);
    if (v.permissions) assertMayTick(admin);
    if (v.isSuperadmin && !admin.isSuperadmin) throw forbidden("Only a superadmin can make another superadmin.");
    await assertCanGive(admin, v);
    const { password, save } = await passwordFor(admin, typed);
    try {
      await getDb().insert(schema.adminUsers).values({ ...v, ...save });
    } catch (e) {
      if (brokenRule(e) === "admin_users_email_uq") throw conflict("An admin with that email already exists.");
      throw e;
    }
    await audit(admin, "admin.create", v.email, undefined, { name: v.name, roleId: v.roleId, permissions: v.permissions, isSuperadmin: v.isSuperadmin, password: password ? "one-time" : "chosen by the superadmin" });
    return { password };
  });
}

const USER_LABEL: Record<string, string> = { name: "the name", email: "the email", roleId: "the role", permissions: "what this person can do", isSuperadmin: "“Superadmin”", enabled: "“Can log in”" };

/** `was`: what the row showed when the page was opened, so an old page can't switch a disabled login back on. */
export async function updateAdminUser(id: string, data: unknown, was: unknown): Promise<Result<{ note?: string }>> {
  return act("users.manage", async admin => {
    const { before, v, others } = await oneAtATime("team", async tx => {
      const typed = z.object({ name: Name, email: Email.optional(), roleId: z.uuid().nullable(), permissions: OwnAccess, isSuperadmin: z.boolean(), enabled: z.boolean() }).parse(data);
      const [before] = await tx.select().from(schema.adminUsers).where(eq(schema.adminUsers.id, z.uuid().parse(id))).for("update");
      if (!before) throw notFound();
      if (typed.email === before.email.toLowerCase()) typed.email = before.email; // saved with capitals: not a change
      const { value: v, others } = mergeForm(typed, was, before, k => USER_LABEL[k] ?? k);
      const newEmail = v.email !== undefined && v.email !== before.email;
      if (newEmail) {
        // the email is what they log in with and where login codes go, so a wrong one locks them out
        if (!admin.isSuperadmin) throw forbidden("Only a superadmin can change someone's email.");
        if (isOwner(before.email)) throw badRequest("This is the main login. Its email can't be changed.");
        if (id === admin.id) throw badRequest("You can't change your own email. Ask another superadmin.");
      }
      if (isOwner(before.email) && ((before.isSuperadmin && !v.isSuperadmin) || (before.enabled && !v.enabled))) {
        throw badRequest("This is the main login. It can't be disabled or lose superadmin.");
      }
      if ((v.isSuperadmin !== before.isSuperadmin) && !admin.isSuperadmin) throw forbidden("Only a superadmin can grant or remove superadmin.");
      if (before.isSuperadmin && !admin.isSuperadmin) throw forbidden("Only a superadmin can change a superadmin's account.");
      if (id === admin.id && v.roleId !== before.roleId && !admin.isSuperadmin) throw forbidden("You can't change your own role. Ask a superadmin.");
      if (!same(v.permissions, before.permissions)) assertMayTick(admin);
      if (v.roleId !== before.roleId) await assertCanGive(admin, v);
      if (id !== admin.id) await assertCanGive(admin, before); // no changing an admin who can do more than you
      if (before.isSuperadmin && (!v.isSuperadmin || !v.enabled) && (await superadminCount(id)) === 0) {
        throw badRequest("This is the last active superadmin. Make someone else a superadmin first.");
      }
      if (id === admin.id && !v.enabled) throw badRequest("You can't disable your own account.");
      try { await tx.update(schema.adminUsers).set({ ...v, updatedAt: new Date() }).where(eq(schema.adminUsers.id, id)); } catch (e) {
        if (brokenRule(e) === "admin_users_email_uq") throw conflict("An admin with that email already exists.");
        throw e;
      }
      if (!v.enabled || newEmail) await tx.delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, id));
      return { before, v, others };
    });
    await audit(admin, "admin.update", before.email,
      { name: before.name, email: before.email, roleId: before.roleId, permissions: before.permissions, isSuperadmin: before.isSuperadmin, enabled: before.enabled }, v);
    return others ? { note: OTHERS_KEPT } : {};
  });
}

/** Changes someone else's password (see passwordFor) and logs them out everywhere. */
export async function resetAdminPassword(id: string, typed?: unknown): Promise<Result<{ password: string | null }>> {
  return act("users.manage", async admin => {
    const [user] = await getDb().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, z.uuid().parse(id)));
    if (!user) throw notFound();
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can change someone's password.");
    if (user.id === admin.id) throw badRequest("Change your own password under Your account.");
    // resetting a password means being able to log in as that admin: only for admins who can't do more than you
    await assertCanGive(admin, user);
    const { password, save } = await passwordFor(admin, typed);
    await getDb().update(schema.adminUsers).set({ ...save, updatedAt: new Date() }).where(eq(schema.adminUsers.id, id));
    await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.adminId, id));
    await revokeKeysOf(id);
    await audit(admin, "admin.password_reset", user.email, undefined, { password: password ? "one-time" : "chosen by the superadmin" });
    return { password };
  });
}

/**
 * Deletes an admin for good. Logged out at once and their API keys stop; what they did stays in order histories and in
 * the audit log (which keeps their email). Superadmins only, never yourself or the main login, so one superadmin always remains.
 */
export async function deleteAdminUser(id: unknown): Promise<Result> {
  return act("users.manage", async admin => {
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can delete an admin.");
    const who = z.uuid().parse(id);
    if (who === admin.id) throw badRequest("You can't delete your own account.");
    const u = schema.adminUsers, k = schema.apiKeys;
    const gone = await getDb().transaction(async tx => {
      // locked in one order, so two superadmins deleting each other at the same moment can't leave none
      const supers = await tx.select({ id: u.id }).from(u).where(and(eq(u.isSuperadmin, true), eq(u.enabled, true))).orderBy(u.id).for("update");
      if (!supers.some(s => s.id === admin.id)) throw forbidden();
      await tx.update(k).set({ revokedAt: new Date() }).where(and(eq(k.createdBy, who), isNull(k.revokedAt)));
      const [row] = await tx.delete(u).where(eq(u.id, who)).returning({ email: u.email, name: u.name, roleId: u.roleId, permissions: u.permissions, isSuperadmin: u.isSuperadmin });
      if (!row) throw notFound("That admin is already deleted.");
      if (isOwner(row.email)) throw badRequest("This is the main login. It can't be deleted."); // undoes the delete
      return row;
    });
    await audit(admin, "admin.delete", gone.email, gone);
    return {};
  });
}

/** One field per permission, so two superadmins can each change one. */
const roleFields = (r: { name: string; description: string; permissions: string[] }) =>
  ({ name: r.name, description: r.description, ...Object.fromEntries(r.permissions.filter(isPermission).map(p => [`can ${p}`, true])) });
const RoleWas = z.object({ name: z.string(), description: z.string(), permissions: z.array(z.string()) });

/** `was`: what the role showed when the page was opened, so an old page can't give a removed permission back. */
export async function saveRole(id: string | null, data: unknown, was?: unknown): Promise<Result<{ note?: string }>> {
  return act("users.manage", async admin => {
    // roles decide what every admin can do, so only a superadmin may create or change them
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can create or change roles.");
    const v = z.object({ name: Name, description: z.string().trim().max(300), permissions: Perms }).parse(data);
    let others = false;
    try {
      if (id) {
        const old = roleFields(RoleWas.parse(Was.parse(was)));
        const { before, saved } = await getDb().transaction(async tx => {
          const [before] = await tx.select().from(schema.roles).where(eq(schema.roles.id, z.uuid().parse(id))).for("update");
          if (!before) throw notFound();
          const m = keepOthers(roleFields(v), old, roleFields(before), k => `the ${k}`);
          others = m.others;
          const saved = { name: m.value.name as string, description: m.value.description as string, permissions: ALL_PERMISSIONS.filter(p => m.value[`can ${p}`]) };
          await tx.update(schema.roles).set({ ...saved, updatedAt: new Date() }).where(eq(schema.roles.id, id));
          return { before, saved };
        });
        await audit(admin, "role.update", saved.name, { name: before.name, description: before.description, permissions: before.permissions }, saved);
      } else {
        await getDb().insert(schema.roles).values(v);
        await audit(admin, "role.create", v.name, undefined, v);
      }
    } catch (e) {
      if (brokenRule(e) === "roles_name_unique") throw conflict("A role with that name already exists.");
      throw e;
    }
    return others ? { note: OTHERS_KEPT } : {};
  });
}

export async function deleteRole(id: string): Promise<Result> {
  return act("users.manage", async admin => {
    if (!admin.isSuperadmin) throw forbidden("Only a superadmin can delete roles.");
    const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.adminUsers).where(eq(schema.adminUsers.roleId, z.uuid().parse(id)));
    if (n > 0) throw badRequest(`${n} admin${n === 1 ? " has" : "s have"} this role. Give them another role first.`);
    const [row] = await getDb().delete(schema.roles).where(eq(schema.roles.id, id)).returning();
    if (!row) throw notFound();
    await audit(admin, "role.delete", row.name, row);
    return {};
  });
}

/* ---------- API keys (read-only) ---------- */

export async function createApiKey(data: unknown): Promise<Result<{ key: string }>> {
  return act("apikeys.manage", async admin => {
    const v = z.object({
      name: Name,
      scopes: z.array(z.string()).transform(s => s.filter(x => (ALL_SCOPES as string[]).includes(x))).pipe(z.array(z.string()).min(1, "Pick at least one thing this key can read.")),
    }).parse(data);
    // a key can't read more than the admin making it can see (else "API keys" would be a way round their role)
    const beyond = v.scopes.filter(s => { const need = SCOPE_NEEDS[s as ApiScope]; return need && !admin.isSuperadmin && !admin.permissions.includes(need); });
    if (beyond.length) throw forbidden(`You can't give a key access you don't have yourself (${beyond.join(", ")}).`);
    const key = `pwk_${randomToken(24)}`;
    const expiresAt = new Date(Date.now() + API_KEY_DAYS * 864e5);
    await getDb().insert(schema.apiKeys).values({ name: v.name, prefix: key.slice(0, 10), keyHash: sha256(key), scopes: v.scopes, createdBy: admin.id, expiresAt });
    await audit(admin, "apikey.create", v.name, undefined, { scopes: v.scopes });
    return { key };
  });
}

export async function revokeApiKey(id: string): Promise<Result> {
  return act("apikeys.manage", async admin => {
    const [key] = await getDb().select({ createdBy: schema.apiKeys.createdBy, maker: schema.adminUsers.isSuperadmin }).from(schema.apiKeys)
      .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.apiKeys.createdBy)).where(eq(schema.apiKeys.id, z.uuid().parse(id)));
    if (!key) throw notFound();
    // a superadmin's key can only be stopped by a superadmin (or its maker)
    if (key.maker && !admin.isSuperadmin && key.createdBy !== admin.id) throw forbidden("Only a superadmin can revoke a superadmin's key.");
    const [row] = await getDb().update(schema.apiKeys).set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.id, id), sql`${schema.apiKeys.revokedAt} is null`)).returning();
    if (!row) throw notFound();
    await audit(admin, "apikey.revoke", row.name);
    return {};
  });
}

/**
 * "Send to live website": copies everything published here (words, logo, prices) to the live website, then asks it to
 * refresh straight away. `withDrafts` publishes the saved drafts first; without it they stay drafts.
 */
export async function publishToLive(withDrafts = false): Promise<Result<{ message: string }>> {
  return act("live.publish", async admin => {
    if (withDrafts === true) {
      const [content, pricing] = await Promise.all([getContentForAdmin(), getPricingForAdmin()]);
      if ((content.drafted.length && !can(admin, "content.edit")) || (pricing.drafted && !can(admin, "catalog.edit"))) {
        throw forbidden("You can’t publish these drafts. Ask someone who can edit the website content and prices.");
      }
      if (content.drafted.length) await publishDrafts(admin, content.drafted);
      if (pricing.drafted) await publishPriceDraft(admin);
    }
    const ping = await sendLive(admin);
    return {
      message: ping.ok
        ? "Sent to the live website. It shows the new version within half a minute, also on pages customers already have open."
        : `Saved for the live website, but ${ping.reason}. It picks the changes up by itself within 15 minutes.`,
    };
  });
}

/* ---------- Pincode directory (Admin → Payments, OTP & email) ---------- */

/** Saves or removes the data.gov.in API key used to download the pincode directory. */
export async function savePincodeKey(key: unknown): Promise<Result<{ message: string }>> {
  return act("integrations.manage", async admin => {
    const k = z.string().trim().max(100).parse(key ?? "");
    const message = await savePincodeKeyHere(k, admin.id);
    await audit(admin, "pincodes.key", "pincodes", undefined, { apiKey: k ? "saved" : "removed" });
    return { message };
  });
}

/** Starts downloading the latest directory from data.gov.in; the screen follows it with pincodeStatus(). */
export async function startPincodeUpdate(): Promise<Result> {
  return act("integrations.manage", async admin => {
    const run = await startGovDownload(admin.id);
    after(run);
    await audit(admin, "pincodes.update", "pincodes", undefined, { source: "data.gov.in" });
    return {};
  });
}

/** One piece of an uploaded CSV, already reduced to one row per pincode in the admin's browser; the last piece swaps it in. */
export async function uploadPincodes(input: unknown): Promise<Result<{ message: string; done: boolean }>> {
  return act("integrations.manage", async admin => {
    const v = z.object({
      id: z.string().regex(/^[\w-]{8,64}$/), part: z.number().int(), parts: z.number().int(),
      rows: z.record(z.string().max(80), z.string().max(600_000)),
    }).parse(input);
    const count = await stageUploadPart(v.id, v.part, v.parts, unpackRows(v.rows), admin.id);
    if (count === null) return { message: `Part ${v.part + 1} of ${v.parts} received.`, done: false };
    await audit(admin, "pincodes.update", "pincodes", undefined, { source: "csv", count });
    return { message: `Pincode directory replaced: ${count.toLocaleString("en-IN")} pincodes.`, done: true };
  });
}

export async function pincodeStatus(): Promise<Result<{ view: PincodeView }>> {
  return act("integrations.manage", async () => ({ view: await getPincodeView() }));
}
