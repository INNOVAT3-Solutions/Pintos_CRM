"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { fmtDuration } from "@/lib/format";
import { PLACES } from "./sections";
import type { JobResult } from "./actions";

/*
 * Section timing on a started job. The crew picks a service and where on the property
 * ("Roof Wash · Back"), starts it when the washing starts, and finishes it before the next one.
 * Only one section runs at a time (the database enforces it too).
 */

const uuid = z.string().uuid();

async function startedJob(jobId: string) {
  if (!uuid.safeParse(jobId).success) return null;
  const db = await getDb();
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, jobId));
  return job ?? null;
}

const running = async (jobId: string) => {
  const db = await getDb();
  const [r] = await db
    .select()
    .from(schema.jobSections)
    .where(and(eq(schema.jobSections.jobId, jobId), isNull(schema.jobSections.endedAt)));
  return r ?? null;
};

const label = (s: { service: string; place: string }) => (s.place ? `${s.service} · ${s.place}` : s.service);

function refresh(jobId: string, contactId: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/customers/${contactId}`);
}

/** The services a section can be for: the job's own services (or its title when it has none). */
const servicesOf = (job: { services: { name: string }[]; title: string }) =>
  job.services.length ? [...new Set(job.services.map((s) => s.name))] : [job.title];

export async function startSection(jobId: string, service: string, place: string): Promise<JobResult> {
  const user = await requireUser();
  const job = await startedJob(jobId);
  if (!job) return { error: "That job no longer exists." };
  if (job.status !== "in_progress") return { error: "Start the job first." };
  if (!servicesOf(job).includes(service)) return { error: "Pick one of this job's services." };
  if (!(PLACES as readonly string[]).includes(place)) return { error: "Pick where on the property." };
  const open = await running(jobId);
  if (open) return { error: `Finish ${label(open)} first.` };
  const db = await getDb();
  try {
    await db.insert(schema.jobSections).values({ jobId, contactId: job.contactId, service, place, startedAt: new Date(), staffName: user.name });
  } catch {
    // Another phone started one at the same moment.
    const other = await running(jobId);
    return { error: other ? `${label(other)} is already running. Finish it first.` : "Couldn't start the clock. Try again." };
  }
  refresh(jobId, job.contactId);
  return { ok: "Saved." };
}

export async function finishSection(jobId: string): Promise<JobResult> {
  await requireUser();
  const job = await startedJob(jobId);
  if (!job) return { error: "That job no longer exists." };
  const open = await running(jobId);
  if (!open) return { error: "Nothing is being timed right now." };
  const now = new Date();
  const db = await getDb();
  await db.update(schema.jobSections).set({ endedAt: now }).where(eq(schema.jobSections.id, open.id));
  refresh(jobId, job.contactId);
  return { ok: `${label(open)} done in ${fmtDuration(now.getTime() - open.startedAt!.getTime())}.` };
}

/** Started by mistake: throw the running clock away. */
export async function discardSection(jobId: string): Promise<JobResult> {
  await requireUser();
  const job = await startedJob(jobId);
  if (!job) return { error: "That job no longer exists." };
  const open = await running(jobId);
  if (!open) return { error: "Nothing is being timed right now." };
  const db = await getDb();
  await db.delete(schema.jobSections).where(eq(schema.jobSections.id, open.id));
  refresh(jobId, job.contactId);
  return { ok: "Saved." };
}

/** A service this house was already timed for: mark it done without the clock. */
export async function markServiceDone(jobId: string, service: string): Promise<JobResult> {
  const user = await requireUser();
  const job = await startedJob(jobId);
  if (!job) return { error: "That job no longer exists." };
  if (job.status !== "in_progress") return { error: "Start the job first." };
  if (!servicesOf(job).includes(service)) return { error: "Pick one of this job's services." };
  const now = new Date();
  const db = await getDb();
  await db.insert(schema.jobSections).values({ jobId, contactId: job.contactId, service, place: "", startedAt: null, endedAt: now, staffName: user.name });
  refresh(jobId, job.contactId);
  return { ok: "Saved." };
}

/** Remove a finished section (wrong service or place). Only while the job is still open. */
export async function removeSection(jobId: string, sectionId: string): Promise<JobResult> {
  await requireUser();
  const job = await startedJob(jobId);
  if (!job || !uuid.safeParse(sectionId).success) return { error: "That section no longer exists." };
  if (job.status !== "in_progress") return { error: "This job is closed, so its times are kept." };
  const db = await getDb();
  await db.delete(schema.jobSections).where(and(eq(schema.jobSections.id, sectionId), eq(schema.jobSections.jobId, jobId)));
  refresh(jobId, job.contactId);
  return { ok: "Saved." };
}
