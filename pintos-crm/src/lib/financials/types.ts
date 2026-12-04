import { z } from "zod";
import type { ExpenseCategory } from "@/lib/db/schema";

/** Shared by the server and the browser (no server-only imports here). */

/** What Nick calls each stored category. Stored values stay as they are. */
export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  "Supplies & chemicals": "Chemicals",
  Fuel: "Gas",
  Equipment: "Equipment",
  Labor: "Labor",
  Insurance: "Insurance",
  Marketing: "Marketing",
  Software: "Software / CRM",
  Other: "Other",
};

/** Job-cost kinds logged against a job, in the order they're shown. */
export const JOB_COST_KINDS = [
  { category: "Supplies & chemicals", label: "Chemicals", unit: "gal", byQty: true },
  { category: "Fuel", label: "Gas", unit: "gal", byQty: true },
  { category: "Other", label: "Other", unit: null, byQty: false },
] as const satisfies readonly { category: ExpenseCategory; label: string; unit: string | null; byQty: boolean }[];

export const costSettingsSchema = z.object({
  /** $ per gallon of mixed chemical used on a job (prices chemical usage). */
  chemicalPerGallon: z.number().min(0).max(1000),
  /** $ per gallon of gas. */
  gasPerGallon: z.number().min(0).max(100),
  /** Fixed costs that repeat every month (insurance, the CRM…). */
  fixed: z
    .array(z.object({ name: z.string().trim().min(1).max(60), monthly: z.number().min(0).max(1_000_000) }))
    .max(30),
});
export type CostSettings = z.infer<typeof costSettingsSchema>;

export const DEFAULT_COSTS: CostSettings = {
  chemicalPerGallon: 0,
  gasPerGallon: 0,
  fixed: [
    { name: "Insurance", monthly: 0 },
    { name: "CRM", monthly: 0 },
  ],
};

export const fixedMonthly = (c: CostSettings) => c.fixed.reduce((s, f) => s + f.monthly, 0);

/* ---------------- Report shapes ---------------- */

export type PeriodKey = "today" | "this-month" | "last-month" | "ytd" | "range";

export interface ReportTotals {
  /** Work completed (jobs marked completed) in the period. */
  revenue: number;
  /** GHL payments received (live, net of refunds). */
  collected: number;
  chemicals: number;
  gas: number;
  otherJob: number;
  /** All costs logged against jobs. */
  jobCosts: number;
  /** Monthly fixed costs (prorated by day) plus one-off expenses not tied to a job. */
  overhead: number;
  /** Revenue minus job costs minus overhead. */
  net: number;
  jobsDone: number;
  chemicalGallons: number;
  gasGallons: number;
}

export interface JobRow {
  id: string;
  number: number;
  title: string;
  customer: string;
  /** Miami date it was completed (or of its first cost, if not completed yet). */
  date: string;
  completed: boolean;
  revenue: number;
  chemicals: number;
  chemicalGallons: number;
  gas: number;
  gasGallons: number;
  otherJob: number;
  /** This job's share of its month's overhead (fixed + one-offs ÷ jobs completed that month). */
  overheadShare: number;
  net: number;
  /** Time on site, when the job was timed. */
  minutes: number | null;
}

export interface DayRow {
  date: string;
  jobsDone: number;
  revenue: number;
  collected: number;
  jobCosts: number;
  overhead: number;
  net: number;
}

export interface Report {
  period: PeriodKey;
  from: string;
  to: string;
  label: string;
  today: string;
  totals: ReportTotals;
  jobs: JobRow[];
  days: DayRow[];
  /** The cost settings the report used (cost per gallon, fixed monthly costs). */
  costs: CostSettings;
  ghlError: string | null;
  /** True while the current month is still running (overhead shares will shift as more jobs finish). */
  overheadIsEstimate: boolean;
}
