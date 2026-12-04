"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { EXPENSE_CATEGORIES } from "@/lib/db/schema";
import { getCostSettings, saveCostSettings } from "./costs";
import { costSettingsSchema, type CostSettings } from "./types";

export interface ExpenseResult {
  ok?: string;
  error?: string;
}

const expenseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  vendor: z.string().trim().min(1, "Who was it paid to?").max(120),
  category: z.enum(EXPENSE_CATEGORIES),
  amount: z.number().positive("Enter an amount").max(1_000_000),
  notes: z.string().max(500),
  /** Optional: the job this was spent on (chemicals, gas…). */
  jobId: z.string().uuid().nullable().optional(),
});

export async function addExpense(input: z.infer<typeof expenseSchema>): Promise<ExpenseResult> {
  const user = await requireUser();
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the expense." };
  const db = await getDb();
  await db.insert(schema.expenses).values({ ...parsed.data, jobId: parsed.data.jobId ?? null, staffId: user.id, staffName: user.name });
  revalidatePath("/financials");
  revalidatePath("/dashboard");
  if (parsed.data.jobId) revalidatePath(`/jobs/${parsed.data.jobId}`);
  return { ok: "Expense added." };
}

export async function deleteExpense(id: string): Promise<ExpenseResult> {
  await requireUser();
  if (!z.string().uuid().safeParse(id).success) return { error: "Unknown expense." };
  const db = await getDb();
  const [gone] = await db.delete(schema.expenses).where(eq(schema.expenses.id, id)).returning({ jobId: schema.expenses.jobId });
  revalidatePath("/financials");
  revalidatePath("/dashboard");
  if (gone?.jobId) revalidatePath(`/jobs/${gone.jobId}`);
  return { ok: "Expense removed." };
}

/* ---------------- Costs logged on a job ---------------- */

const jobCostSchema = z.object({
  jobId: z.string().uuid(),
  kind: z.enum(["chemicals", "gas", "other"]),
  /** Gallons used (chemicals / gas). */
  gallons: z.number().min(0).max(10_000).nullable(),
  /** Dollar amount; when empty for chemicals/gas it's priced from the cost per gallon. */
  amount: z.number().min(0).max(1_000_000).nullable(),
  note: z.string().trim().max(200),
});

const KIND = {
  chemicals: { category: "Supplies & chemicals", label: "Chemicals" },
  gas: { category: "Fuel", label: "Gas" },
  other: { category: "Other", label: "Other job cost" },
} as const;

export async function addJobCost(input: z.infer<typeof jobCostSchema>): Promise<ExpenseResult> {
  const user = await requireUser();
  const parsed = jobCostSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the amount and try again." };
  const v = parsed.data;
  const db = await getDb();
  const [job] = await db.select({ id: schema.jobs.id, number: schema.jobs.number }).from(schema.jobs).where(eq(schema.jobs.id, v.jobId));
  if (!job) return { error: "That job no longer exists." };

  let amount = v.amount ?? 0;
  if (!amount && v.gallons && v.kind !== "other") {
    const c = await getCostSettings();
    const per = v.kind === "chemicals" ? c.chemicalPerGallon : c.gasPerGallon;
    if (!per) {
      return { error: `Set the cost per gallon of ${v.kind === "chemicals" ? "chemical" : "gas"} in Financials → Cost settings, or enter the dollar amount.` };
    }
    amount = Math.round(v.gallons * per * 100) / 100;
  }
  if (amount <= 0) return { error: v.kind === "other" ? "Enter the amount." : "Enter the gallons used or the dollar amount." };

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const withGallons = v.kind !== "other" && !!v.gallons;
  await db.insert(schema.expenses).values({
    date: today,
    vendor: `Job #${job.number}`,
    category: KIND[v.kind].category,
    amount,
    jobId: job.id,
    quantity: withGallons ? v.gallons : null,
    unit: withGallons ? "gal" : null,
    notes: v.note,
    staffId: user.id,
    staffName: user.name,
  });
  revalidatePath(`/jobs/${job.id}`);
  revalidatePath("/financials");
  return { ok: `${KIND[v.kind].label} added: $${amount.toFixed(2)}${withGallons ? ` (${v.gallons} gal)` : ""}.` };
}

/* ---------------- Cost settings ---------------- */

export async function updateCostSettings(input: CostSettings): Promise<ExpenseResult> {
  const user = await requireAdmin();
  const parsed = costSettingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the numbers." };
  await saveCostSettings(parsed.data, user.name);
  revalidatePath("/financials");
  return { ok: "Cost settings saved." };
}

const fixedSchema = z.object({
  name: z.string().trim().min(1, "Name the cost (e.g. Insurance)").max(60),
  monthly: z.number().positive("Enter the monthly amount").max(1_000_000),
});

/** Add a cost that repeats every month (from Add an expense → Every month). Same list as Cost settings. */
export async function addFixedCost(input: z.infer<typeof fixedSchema>): Promise<ExpenseResult> {
  const user = await requireAdmin();
  const parsed = fixedSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the cost." };
  const cur = await getCostSettings();
  const { name, monthly } = parsed.data;
  const same = (f: { name: string }) => f.name.toLowerCase() === name.toLowerCase();
  // The same name again updates that cost instead of listing it twice.
  const fixed = cur.fixed.some(same) ? cur.fixed.map((f) => (same(f) ? { name: f.name, monthly } : f)) : [...cur.fixed, { name, monthly }];
  const next = costSettingsSchema.safeParse({ ...cur, fixed });
  if (!next.success) return { error: "You can list up to 30 fixed costs." };
  await saveCostSettings(next.data, user.name);
  revalidatePath("/financials");
  revalidatePath("/dashboard");
  return { ok: `${name} saved as a fixed cost: $${monthly.toFixed(2)} every month.` };
}
