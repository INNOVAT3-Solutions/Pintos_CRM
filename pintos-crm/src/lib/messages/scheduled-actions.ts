"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { messageSettingsSchema, saveMessageSettings } from "./settings";

export async function cancelScheduledMessage(id: string): Promise<{ ok?: string; error?: string }> {
  await requireUser();
  if (!z.string().uuid().safeParse(id).success) return { error: "Invalid message." };
  const db = await getDb();
  const [row] = await db
    .update(schema.scheduledMessages)
    .set({ status: "cancelled" })
    .where(and(eq(schema.scheduledMessages.id, id), eq(schema.scheduledMessages.status, "pending")))
    .returning({ jobId: schema.scheduledMessages.jobId });
  if (!row) return { error: "Already sent or cancelled." };
  if (row.jobId) revalidatePath(`/jobs/${row.jobId}`);
  return { ok: "Follow-up text cancelled." };
}

export async function updateMessageSettings(input: unknown): Promise<{ ok?: string; error?: string }> {
  const me = await requireAdmin();
  const parsed = messageSettingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the settings." };
  await saveMessageSettings(parsed.data, me.name);
  revalidatePath("/settings/messages");
  return { ok: "Saved. New crew alerts, confirmations and follow-ups use these texts." };
}
