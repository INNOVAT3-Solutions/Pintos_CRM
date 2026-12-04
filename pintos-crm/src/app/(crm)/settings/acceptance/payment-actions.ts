"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { paymentModeSchema, savePaymentMode } from "@/lib/payments/settings";

export async function updatePaymentMode(input: unknown): Promise<{ ok?: string; error?: string }> {
  const me = await requireAdmin();
  const mode = paymentModeSchema.safeParse(input);
  if (!mode.success) return { error: "Pick Off, Test mode or Live." };
  await savePaymentMode(mode.data, me.name);
  revalidatePath("/settings/acceptance");
  return {
    ok:
      mode.data === "off"
        ? "Online card payments are off."
        : mode.data === "test"
          ? "Test mode on: invoices use Stripe test mode (card 4242 4242 4242 4242)."
          : "Live: customers now pay by card when they accept.",
  };
}
