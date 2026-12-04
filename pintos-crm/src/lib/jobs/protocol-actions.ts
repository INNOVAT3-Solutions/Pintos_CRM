"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { protocolSchema, saveJobProtocol } from "./protocol";

export async function updateJobProtocol(input: unknown): Promise<{ ok?: string; error?: string }> {
  const me = await requireAdmin();
  const parsed = protocolSchema.safeParse(input);
  if (!parsed.success) return { error: "Each step needs some text (up to 120 characters)." };
  await saveJobProtocol({ steps: parsed.data.steps.filter(Boolean) }, me.name);
  revalidatePath("/settings/job-steps");
  revalidatePath("/jobs", "layout");
  return { ok: "Saved. Jobs started from now on walk the crew through these steps." };
}
