import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

/**
 * The crew's standard steps for every job (Settings → Job steps), e.g. "Pre-wet the plants".
 * Shown in the job walkthrough's Work step, ahead of the job's own services. Starts empty:
 * the steps are Pinto's to write.
 */
export const protocolSchema = z.object({
  steps: z.array(z.string().trim().min(1).max(120)).max(30),
});
export type JobProtocol = z.infer<typeof protocolSchema>;

const KEY = "jobProtocol";

export async function getJobProtocol(): Promise<JobProtocol> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  const parsed = protocolSchema.safeParse(row?.value ?? { steps: [] });
  return parsed.success ? parsed.data : { steps: [] };
}

export async function saveJobProtocol(value: JobProtocol, by: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key: KEY, value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}
