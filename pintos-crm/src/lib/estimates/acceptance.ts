import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

/**
 * What the homeowner agrees to when accepting online, and where they pay.
 * Stored as settings key "acceptance" (Settings → Terms & payment).
 */
export const acceptanceSchema = z.object({
  /** Terms & conditions shown above the signature box. Empty = no terms step. */
  termsText: z.string().max(20_000),
  /** Set whenever the terms text changes; saved with each acceptance as its version. */
  termsUpdatedAt: z.string().nullable(),
  /** Where "Pay online" goes after signing (a Stripe or GHL payment link). Empty = we'll send one. */
  paymentLink: z.union([z.literal(""), z.string().url().max(500)]),
});
export type AcceptanceSettings = z.infer<typeof acceptanceSchema>;

const DEFAULTS: AcceptanceSettings = { termsText: "", termsUpdatedAt: null, paymentLink: "" };
const KEY = "acceptance";

export async function getAcceptanceSettings(): Promise<AcceptanceSettings> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  const parsed = acceptanceSchema.safeParse(row?.value ?? DEFAULTS);
  return parsed.success ? parsed.data : DEFAULTS;
}

export async function saveAcceptanceSettings(value: AcceptanceSettings, by: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key: KEY, value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}
