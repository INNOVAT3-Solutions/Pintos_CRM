"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { acceptanceSchema, getAcceptanceSettings, saveAcceptanceSettings } from "@/lib/estimates/acceptance";

export async function updateAcceptanceSettings(input: { termsText: string; paymentLink: string }): Promise<{ ok?: string; error?: string }> {
  const user = await requireAdmin();
  const current = await getAcceptanceSettings();
  const termsText = input.termsText.replace(/\r\n/g, "\n").trim();
  const next = {
    termsText,
    // A new version whenever the wording changes, so each acceptance records which terms were agreed to.
    termsUpdatedAt: termsText === current.termsText ? current.termsUpdatedAt : termsText ? new Date().toISOString() : null,
    paymentLink: input.paymentLink.trim(),
  };
  const parsed = acceptanceSchema.safeParse(next);
  if (!parsed.success) return { error: next.paymentLink && !/^https?:\/\//.test(next.paymentLink) ? "The payment link must start with https://" : (parsed.error.issues[0]?.message ?? "Check the fields.") };
  await saveAcceptanceSettings(parsed.data, user.name);
  revalidatePath("/settings/acceptance");
  return { ok: "Saved. New estimates links use these right away." };
}
