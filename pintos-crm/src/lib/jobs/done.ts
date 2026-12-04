import "server-only";
import { randomBytes } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Job } from "@/lib/db/schema";
import { sendSms } from "@/lib/ghl/conversations";
import { GhlError } from "@/lib/ghl/client";
import { getMessageSettings } from "@/lib/messages/settings";
import { COMPANY } from "@/lib/messages/templates";
import type { PhotoArea } from "@/lib/photos/areas";
import { appOrigin } from "./confirm";

/*
 * Before & after: "before" is the estimate's photos (taken when the job was sold) plus
 * any the crew takes on arrival; "after" is the photos the crew takes when the work is done. When the job is
 * completed the customer gets a text with a link to see them side by side.
 */

export interface JobPhoto {
  id: string;
  area: PhotoArea;
  caption: string;
  createdAt: string;
  /** Taken by the crew on this job (so it can be removed until the before & after is sent); false = from the estimate. */
  onJob: boolean;
}

const info = (p: { id: string; area: PhotoArea; caption: string; createdAt: Date; stage?: unknown }): JobPhoto => ({
  id: p.id,
  area: p.area,
  caption: p.caption,
  createdAt: p.createdAt.toISOString(),
  onJob: p.stage !== undefined,
});

export async function jobPhotos(job: Pick<Job, "id" | "estimateId">): Promise<{ before: JobPhoto[]; after: JobPhoto[] }> {
  const db = await getDb();
  const cols = { id: schema.photos.id, area: schema.photos.area, caption: schema.photos.caption, createdAt: schema.photos.createdAt };
  const onJob = await db.select({ ...cols, stage: schema.photos.stage }).from(schema.photos).where(eq(schema.photos.jobId, job.id)).orderBy(asc(schema.photos.createdAt));
  // Job photos are "after" unless the crew took them as "before" on arrival (stage null = after, older rows).
  const after = onJob.filter((p) => p.stage !== "before");
  const crewBefore = onJob.filter((p) => p.stage === "before");
  let before: { id: string; area: PhotoArea; caption: string; createdAt: Date }[] = [];
  if (job.estimateId) {
    const [est] = await db.select({ photoIds: schema.estimates.photoIds }).from(schema.estimates).where(eq(schema.estimates.id, job.estimateId));
    const ids = est?.photoIds ?? [];
    if (ids.length) {
      const rows = await db.select(cols).from(schema.photos).where(inArray(schema.photos.id, ids));
      // In the order the estimate showed them.
      before = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is (typeof rows)[number] => !!r);
    }
  }
  // The estimate's photos first (when the job was sold), then the ones taken on arrival.
  return { before: [...before, ...crewBefore].map(info), after: after.map(info) };
}

export const doneLink = (origin: string, token: string) => `${origin}/c/done/${token}`;
export const donePhotoUrl = (token: string, id: string, size: "full" | "thumb" = "full") =>
  `/api/public/job-photo/${token}/${id}${size === "thumb" ? "?size=thumb" : ""}`;

/**
 * Text the customer their before & after link. Called when the job is completed;
 * sends once per job, and only when the crew added after photos.
 * Returns what happened, for the "Completed" message staff see.
 */
export async function sendJobDone(job: Job, by: string): Promise<{ sent?: string; skipped?: string; error?: string }> {
  const settings = (await getMessageSettings()).jobDone;
  if (!settings.enabled) return { skipped: "before & after text is off (Settings → Automatic texts)" };
  if (job.doneSentAt) return { skipped: "before & after already sent" };
  const db = await getDb();
  const { after } = await jobPhotos(job);
  if (!after.length) return { skipped: "no after photos on the job, so no before & after text" };
  const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, job.contactId));
  if (!c) return { error: "customer no longer in GHL" };
  if (!c.phone) return { error: "the customer has no phone number" };
  if (c.dnd) return { error: "the customer is on Do Not Disturb" };

  const token = job.doneToken ?? randomBytes(18).toString("base64url");
  if (!job.doneToken) await db.update(schema.jobs).set({ doneToken: token }).where(eq(schema.jobs.id, job.id));
  const origin = await appOrigin();
  const first = c.firstName || c.name.split(" ")[0] || "there";
  const text = settings.text.replaceAll("{first}", first).replaceAll("{company}", COMPANY).replaceAll("{link}", doneLink(origin, token));
  // GHL fetches attachments from the internet, so the photo only goes along from the live (https) CRM.
  const photo = origin.startsWith("https://") ? [`${origin}${donePhotoUrl(token, after[after.length - 1].id)}`] : [];
  try {
    await sendSms(c.id, text, photo);
  } catch (e) {
    return { error: e instanceof GhlError ? e.message : String(e) };
  }
  // Marked only once it actually went out, so a failed text can be sent again from the job page.
  await db.update(schema.jobs).set({ doneSentAt: new Date() }).where(eq(schema.jobs.id, job.id));
  // The customer has these now: keep them in the house's file for good.
  await db.update(schema.photos).set({ sentAt: new Date() }).where(eq(schema.photos.jobId, job.id));
  await db.insert(schema.activity).values({
    staffName: by,
    action: "job.done_photos",
    contactId: job.contactId,
    summary: `Sent the before & after photos for job #${job.number} (${after.length} after photo${after.length === 1 ? "" : "s"})`,
  });
  return { sent: "Before & after photos texted to the customer." };
}
