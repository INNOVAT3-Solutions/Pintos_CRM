import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { costSettingsSchema, DEFAULT_COSTS, type CostSettings } from "./types";

const KEY = "costs";

/** Cost per gallon for chemicals and gas, and the fixed monthly costs (Settings → stored as JSON). */
export async function getCostSettings(): Promise<CostSettings> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, KEY));
  const parsed = costSettingsSchema.safeParse(row?.value ?? DEFAULT_COSTS);
  return parsed.success ? parsed.data : DEFAULT_COSTS;
}

export async function saveCostSettings(value: CostSettings, by: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key: KEY, value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}
