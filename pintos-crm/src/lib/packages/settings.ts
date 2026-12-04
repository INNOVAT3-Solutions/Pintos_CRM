import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { DEFAULT_PACKAGES, DEFAULT_PACKAGES_LABEL, packagesLabelSchema, packagesSchema, type CarePackage } from "./types";

export async function getPackages(opts: { activeOnly?: boolean } = {}): Promise<CarePackage[]> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "packages"));
  const parsed = packagesSchema.safeParse(row?.value ?? DEFAULT_PACKAGES);
  const list = parsed.success ? parsed.data : DEFAULT_PACKAGES;
  return opts.activeOnly ? list.filter((p) => p.active) : list;
}

/** The name the packages go by on estimates (renamable in Settings). */
export async function getPackagesLabel(): Promise<string> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "packages_label"));
  const parsed = packagesLabelSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_PACKAGES_LABEL;
}

async function put(key: string, value: unknown, by: string) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key, value, updatedBy: by })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: by, updatedAt: new Date() } });
}

export async function savePackages(value: CarePackage[], label: string, by: string) {
  await put("packages", value, by);
  await put("packages_label", label, by);
}
