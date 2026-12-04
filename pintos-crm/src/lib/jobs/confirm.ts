import "server-only";
import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Job } from "@/lib/db/schema";
import { GhlError } from "@/lib/ghl/client";
import { updateAppointment } from "@/lib/ghl/calendars";
import { recentMessages, sendSms } from "@/lib/ghl/conversations";
import { TZ } from "@/lib/format";
import { getMessageSettings } from "@/lib/messages/settings";
import { COMPANY } from "@/lib/messages/templates";

/*
 * Appointment confirmations. Scheduling a job can text the customer a link to
 * /c/<token>; tapping "Confirm" there (or replying YES) marks the job
 * confirmed, flips the GHL appointment to confirmed, and texts back who is
 * coming, with that person's photo.
 */

const errText = (e: unknown) => (e instanceof GhlError ? e.message : e instanceof Error ? e.message : String(e));

/**
 * The CRM's public address, for links and photo URLs sent to customers.
 * APP_URL wins; on Vercel the production domain; otherwise the current request's host.
 */
export async function appOrigin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3100";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return `${proto}://${host}`;
  } catch {
    return "http://localhost:3100";
  }
}

export const confirmLink = (origin: string, token: string) => `${origin}/c/${token}`;

/** Who is coming: the job's assigned GHL user, as customers should see them. */
export async function techFor(assignedUserId: string | null): Promise<{ name: string; photoPath: string | null; userId: string | null }> {
  const db = await getDb();
  if (!assignedUserId) return { name: "our crew", photoPath: null, userId: null };
  const [[u], [p]] = await Promise.all([
    db.select().from(schema.ghlUsers).where(eq(schema.ghlUsers.id, assignedUserId)),
    db.select().from(schema.teamProfiles).where(eq(schema.teamProfiles.ghlUserId, assignedUserId)),
  ]);
  return {
    name: p?.displayName?.trim() || u?.name || "our crew",
    photoPath: p?.photo ? `/api/public/team-photo/${assignedUserId}?v=${p.photoUpdatedAt?.getTime() ?? 0}` : null,
    userId: assignedUserId,
  };
}

/** "Tuesday, December 9 at 10:00 AM" in Miami time. */
export function whenText(start: Date | null): string {
  if (!start) return "your scheduled time";
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: TZ }).format(start);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ }).format(start);
  return `${day} at ${time}`;
}

export function fillAppointment(
  text: string,
  v: { first: string; when: string; address: string | null; tech: string; link?: string },
): string {
  return text
    .replaceAll("{first}", v.first)
    .replaceAll("{company}", COMPANY)
    .replaceAll("{when}", v.when)
    .replaceAll("{address}", v.address || "your property")
    .replaceAll("{tech}", v.tech)
    .replaceAll("{link}", v.link ?? "");
}

async function customerFor(contactId: string) {
  const db = await getDb();
  const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, contactId));
  return c ?? null;
}

const firstName = (c: { firstName: string | null; name: string }) => c.firstName || c.name.split(" ")[0] || "there";

async function log(contactId: string, action: string, summary: string, by = "CRM (automatic)") {
  const db = await getDb();
  await db.insert(schema.activity).values({ staffName: by, action, contactId, summary });
}

/** The texts exactly as they'd go out for this job (used for previews and the real send). */
export async function appointmentTexts(job: Job, token?: string) {
  const [settings, c, tech, origin] = await Promise.all([
    getMessageSettings().then((s) => s.appointment),
    customerFor(job.contactId),
    techFor(job.assignedUserId),
    appOrigin(),
  ]);
  const vars = {
    first: c ? firstName(c) : "there",
    when: whenText(job.scheduledStart),
    address: job.address,
    tech: tech.name,
    link: confirmLink(origin, token ?? job.confirmToken ?? "<link>"),
  };
  // GHL fetches attachments from the internet, so a photo only goes along when the CRM has a public https address.
  const photoUrl = settings.sendPhoto && tech.photoPath && origin.startsWith("https://") ? `${origin}${tech.photoPath}` : null;
  return {
    settings,
    customer: c,
    tech,
    photoUrl,
    request: fillAppointment(settings.requestText, vars),
    confirmed: fillAppointment(settings.confirmedText, vars),
    onMyWay: fillAppointment(settings.onMyWayText, vars),
  };
}

/** Text the customer a confirm link for a scheduled job. Resets any earlier confirmation. */
export async function requestConfirmation(job: Job, by: string): Promise<{ ok?: string; error?: string }> {
  if (job.status !== "scheduled" || !job.scheduledStart) return { error: "Schedule the job first." };
  const db = await getDb();
  const token = job.confirmToken ?? randomBytes(18).toString("base64url");
  const t = await appointmentTexts(job, token);
  if (!t.customer) return { error: "That customer isn't in GHL anymore." };
  if (!t.customer.phone) return { error: "This customer has no phone number in GHL." };
  if (t.customer.dnd) return { error: "This customer is on Do Not Disturb in GHL, so texts are blocked." };

  try {
    await sendSms(job.contactId, t.request);
  } catch (e) {
    return { error: `GHL couldn't send the confirmation text: ${errText(e)}` };
  }
  await db
    .update(schema.jobs)
    .set({ confirmToken: token, confirmRequestedAt: new Date(), confirmedAt: null, confirmedVia: null, updatedAt: new Date() })
    .where(eq(schema.jobs.id, job.id));
  // Until the customer confirms, the GHL appointment shows as unconfirmed.
  if (job.appointmentId) await updateAppointment(job.appointmentId, { status: "new" }).catch(() => {});
  await log(job.contactId, "job.confirm_requested", `Asked to confirm job #${job.number} for ${whenText(job.scheduledStart)}`, by);
  return { ok: "Confirmation text sent." };
}

/** Mark a job confirmed (from the link, a YES reply, or staff) and text back who's coming. */
export async function confirmJob(job: Job, via: "link" | "sms" | "staff", by?: string): Promise<{ ok: boolean; textError?: string }> {
  const db = await getDb();
  const [row] = await db
    .update(schema.jobs)
    .set({ confirmedAt: new Date(), confirmedVia: via, updatedAt: new Date() })
    .where(and(eq(schema.jobs.id, job.id), isNull(schema.jobs.confirmedAt)))
    .returning();
  if (!row) return { ok: true }; // already confirmed — never text twice

  if (job.appointmentId) await updateAppointment(job.appointmentId, { status: "confirmed" }).catch(() => {});
  const how = { link: "tapped Confirm on their link", sms: "replied YES", staff: `marked confirmed by ${by ?? "staff"}` }[via];
  await log(job.contactId, "job.confirmed", `Job #${job.number} confirmed (${how})`, via === "staff" ? (by ?? "Staff") : "Customer");

  // Staff confirming by hand (e.g. after a phone call) doesn't text the customer.
  if (via === "staff") return { ok: true };
  const t = await appointmentTexts(row);
  if (!t.customer?.phone || t.customer.dnd) return { ok: true };
  try {
    await sendSms(job.contactId, t.confirmed, t.photoUrl ? [t.photoUrl] : []);
    return { ok: true };
  } catch (e) {
    await log(job.contactId, "message.auto_failed", `Confirmed text not sent: ${errText(e)}`);
    return { ok: true, textError: errText(e) };
  }
}

/** "On my way" with the crew member's photo. */
export async function sendOnMyWay(job: Job, by: string): Promise<{ ok?: string; error?: string }> {
  const t = await appointmentTexts(job);
  if (!t.customer?.phone) return { error: "This customer has no phone number in GHL." };
  if (t.customer.dnd) return { error: "This customer is on Do Not Disturb in GHL, so texts are blocked." };
  try {
    await sendSms(job.contactId, t.onMyWay, t.photoUrl ? [t.photoUrl] : []);
  } catch (e) {
    return { error: `GHL couldn't send the text: ${errText(e)}` };
  }
  await log(job.contactId, "message.on_my_way", `Sent “on my way” for job #${job.number}${t.photoUrl ? " (with photo)" : ""}`, by);
  return { ok: t.photoUrl ? "On-my-way text sent with the photo." : "On-my-way text sent." };
}

/** A reply that means "yes, I confirm". Short affirmatives only, in English or Spanish. */
const YES = /^\s*(yes|y|yep|yeah|yup|ya|confirm(ed)?|s[ií]|ok(ay)?|👍)(\b|\s|[.!,]|$)/i;

/**
 * Look for YES replies to pending confirmation requests. Runs from the GHL
 * reply webhook (one customer), and as a backstop from the cron and page loads
 * (everyone waiting), so YES works even before the webhook is set up.
 */
export async function checkSmsConfirmations(contactId?: string): Promise<number> {
  const db = await getDb();
  const waiting = await db
    .select()
    .from(schema.jobs)
    .where(
      and(
        eq(schema.jobs.status, "scheduled"),
        isNotNull(schema.jobs.confirmRequestedAt),
        isNull(schema.jobs.confirmedAt),
        gt(schema.jobs.scheduledStart, new Date(Date.now() - 12 * 3600_000)),
        ...(contactId ? [eq(schema.jobs.contactId, contactId)] : []),
      ),
    )
    .limit(25);
  // One check per customer: a YES confirms their soonest job that's waiting.
  const byContact = new Map<string, Job>();
  for (const j of waiting.sort((a, b) => (a.scheduledStart?.getTime() ?? 0) - (b.scheduledStart?.getTime() ?? 0)))
    if (!byContact.has(j.contactId)) byContact.set(j.contactId, j);

  let confirmed = 0;
  for (const job of byContact.values()) {
    try {
      const since = job.confirmRequestedAt!.toISOString();
      const msgs = await recentMessages(job.contactId, 10);
      const yes = msgs.find((m) => m.direction === "inbound" && m.type === "TYPE_SMS" && m.at > since && YES.test(m.body));
      if (yes) {
        await confirmJob(job, "sms");
        confirmed++;
      }
    } catch (e) {
      console.error("sms confirmation check:", errText(e));
    }
  }
  return confirmed;
}

const g = globalThis as unknown as { __pintosLastConfirmCheck?: number };
/** Throttled backstop for page loads: at most once a minute per server instance. */
export async function checkSmsConfirmationsSoon() {
  const now = Date.now();
  if (g.__pintosLastConfirmCheck && now - g.__pintosLastConfirmCheck < 60_000) return;
  g.__pintosLastConfirmCheck = now;
  try {
    await checkSmsConfirmations();
  } catch (e) {
    console.error("sms confirmation check:", e);
  }
}
