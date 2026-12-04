"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb, schema } from "@/lib/db";
import { confirmJob } from "./confirm";

/**
 * Called from the customer's confirm page (/c/<token>). No login: the secret
 * token in their link is the permission, and it only ever confirms that one job.
 */
export async function confirmAppointment(token: string): Promise<{ ok?: true; error?: string }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { error: "This link isn't valid." };
  const db = await getDb();
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.confirmToken, token));
  if (!job || job.status !== "scheduled" || !job.scheduledStart) return { error: "This appointment can't be confirmed anymore. Please reply to our text or give us a call." };
  if (job.scheduledStart.getTime() < Date.now() - 6 * 3600_000) return { error: "This appointment has already passed." };
  await confirmJob(job, "link");
  revalidatePath(`/c/${token}`);
  revalidatePath(`/jobs/${job.id}`);
  return { ok: true };
}
