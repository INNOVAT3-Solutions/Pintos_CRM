import "server-only";
import { and, eq, inArray, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Job } from "@/lib/db/schema";
import { GhlError } from "@/lib/ghl/client";
import { sendSms } from "@/lib/ghl/conversations";
import { getPackages } from "@/lib/packages/settings";
import { COMPANY } from "./templates";
import { getMessageSettings } from "./settings";

/*
 * Texts the CRM sends on its own later. Rows are created when something
 * happens (a job is completed) and sent by processDueMessages(), which runs
 * from a Vercel cron and opportunistically after staff page loads.
 */

/** Queue the check-in text after a completed job (once per job). Returns when it will go out, or null. */
export async function queuePostJobFollowup(job: Job, by: string): Promise<Date | null> {
  const settings = (await getMessageSettings()).postJob;
  if (!settings.enabled) return null;
  if (job.kind === "plan_visit" && !settings.includePlanVisits) return null;
  const db = await getDb();
  const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, job.contactId));
  if (!c?.phone || c.dnd) return null;

  const best = Math.max(0, ...(await getPackages({ activeOnly: true })).map((p) => p.discountPct));
  const text = settings.text
    .replaceAll("{first}", c.firstName || c.name.split(" ")[0])
    .replaceAll("{company}", COMPANY)
    .replaceAll("{best_discount}", `${best}%`);
  const sendAt = new Date(Date.now() + settings.delayHours * 3600_000);
  const [row] = await db
    .insert(schema.scheduledMessages)
    .values({ contactId: job.contactId, jobId: job.id, kind: "post_job_followup", sendAt, text, createdBy: by })
    .onConflictDoNothing()
    .returning({ sendAt: schema.scheduledMessages.sendAt });
  return row?.sendAt ?? null;
}

/** Cancel texts not sent yet for a job (e.g. the job was cancelled). */
export async function cancelJobMessages(jobId: string) {
  const db = await getDb();
  await db
    .update(schema.scheduledMessages)
    .set({ status: "cancelled" })
    .where(and(eq(schema.scheduledMessages.jobId, jobId), eq(schema.scheduledMessages.status, "pending")));
}

/**
 * Send everything that's due. Each row is claimed (pending → sending) before
 * sending, so two runs at once can never send the same text twice.
 */
export async function processDueMessages(limit = 20): Promise<{ sent: number; failed: number }> {
  const db = await getDb();
  const due = await db
    .select({ id: schema.scheduledMessages.id })
    .from(schema.scheduledMessages)
    .where(and(eq(schema.scheduledMessages.status, "pending"), lte(schema.scheduledMessages.sendAt, new Date())))
    .limit(limit);
  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    const [msg] = await db
      .update(schema.scheduledMessages)
      .set({ status: "sending" })
      .where(and(eq(schema.scheduledMessages.id, id), eq(schema.scheduledMessages.status, "pending")))
      .returning();
    if (!msg) continue; // another run took it
    const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, msg.contactId));
    let error: string | null = null;
    if (!c) error = "customer no longer in GHL";
    else if (!c.phone) error = "no phone number";
    else if (c.dnd) error = "customer is on Do Not Disturb";
    else {
      try {
        await sendSms(c.id, msg.text);
      } catch (e) {
        error = e instanceof GhlError ? e.message : String(e);
      }
    }
    await db
      .update(schema.scheduledMessages)
      .set(error ? { status: "failed", error } : { status: "sent", sentAt: new Date() })
      .where(eq(schema.scheduledMessages.id, id));
    if (error) failed++;
    else sent++;
    await db.insert(schema.activity).values({
      staffName: "CRM (automatic)",
      action: error ? "message.auto_failed" : "message.auto",
      contactId: msg.contactId,
      summary: error ? `Automatic follow-up text not sent: ${error}` : `Automatic follow-up text sent: “${msg.text.slice(0, 80)}${msg.text.length > 80 ? "…" : ""}”`,
    });
  }
  return { sent, failed };
}

/** Throttled trigger for page loads: at most once a minute per server instance. */
const g = globalThis as unknown as { __pintosLastDueRun?: number };
export async function processDueMessagesSoon() {
  const now = Date.now();
  if (g.__pintosLastDueRun && now - g.__pintosLastDueRun < 60_000) return;
  g.__pintosLastDueRun = now;
  try {
    await processDueMessages();
  } catch (e) {
    console.error("scheduled texts:", e);
  }
}

export async function messagesForJob(jobId: string) {
  const db = await getDb();
  return db.select().from(schema.scheduledMessages).where(inArray(schema.scheduledMessages.jobId, [jobId]));
}
