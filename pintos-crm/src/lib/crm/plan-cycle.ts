/**
 * Membership billing cycles (how often a member is billed). Shared by the browser and the server.
 */

export const PLAN_CYCLES: { months: number; label: string; short: string }[] = [
  { months: 1, label: "Monthly", short: "Monthly" },
  { months: 2, label: "Every 2 months", short: "Every 2 mo" },
  { months: 3, label: "Every 3 months (quarterly)", short: "Quarterly" },
  { months: 6, label: "Every 6 months", short: "Every 6 mo" },
  { months: 12, label: "Yearly", short: "Yearly" },
];

/** GHL "Plan Billing Cycle" option names for each billing interval. */
export const CYCLE_LABELS: Record<number, string[]> = {
  1: ["Monthly"],
  2: ["Every 2 Months", "Bi-Monthly", "Bimonthly"],
  3: ["Quarterly", "Every 3 Months"],
  6: ["Semi-Annual", "Semiannual", "Twice a Year", "Every 6 Months"],
  12: ["Annual", "Yearly"],
};

/** Months between bills for a GHL "Plan Billing Cycle" value, or null if it isn't one we know. */
export function cycleFromLabel(v: unknown): number | null {
  const s = (Array.isArray(v) ? v[0] : v)?.toString().trim().toLowerCase();
  if (!s) return null;
  for (const [m, names] of Object.entries(CYCLE_LABELS)) if (names.some((n) => n.toLowerCase() === s)) return Number(m);
  return null;
}

/** A member's plan, as shown on their pipeline card. */
export interface PlanCycle {
  /** Months between bills; null when no cycle is recorded. */
  months: number | null;
  /** Amount per bill, when it came from an estimate accepted in the CRM. */
  perBill: number | null;
}
