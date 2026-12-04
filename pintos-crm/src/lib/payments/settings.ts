import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

/**
 * Online card payments through GHL's connected Stripe account.
 *  - off:  no invoice is made; the manual payment link (Terms & payment) is used if set.
 *  - test: invoices are made in Stripe TEST mode (test cards only, no real money).
 *  - live: real invoices; customers pay by card on GHL's pay page.
 */
export const paymentModeSchema = z.enum(["off", "test", "live"]);
export type PaymentMode = z.infer<typeof paymentModeSchema>;

const KEY = "payments";

export async function getPaymentMode(): Promise<PaymentMode> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  const parsed = paymentModeSchema.safeParse((row?.value as { mode?: unknown } | undefined)?.mode);
  return parsed.success ? parsed.data : "off";
}

export async function savePaymentMode(mode: PaymentMode, by: string) {
  const db = await getDb();
  const value = { mode };
  await db
    .insert(schema.settings)
    .values({ key: KEY, value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}
