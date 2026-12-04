/**
 * Estimate & maintenance-plan pricing. Pure functions shared by the estimate
 * builder, the customer's page and the server — the server always recomputes
 * from these before saving or writing to GHL, so a browser can't change prices.
 */
import type { EstimateLine, Frequency, PlanItem, PlanTerms, PriceUnit } from "@/lib/db/schema";

export const cents = (n: number) => Math.round(n * 100) / 100;

export const FREQUENCIES: { id: Frequency; label: string; months: number }[] = [
  { id: "monthly", label: "Every month", months: 1 },
  { id: "bimonthly", label: "Every 2 months", months: 2 },
  { id: "quarterly", label: "Every 3 months", months: 3 },
  { id: "semiannual", label: "Every 6 months", months: 6 },
  { id: "annual", label: "Once a year", months: 12 },
];
export const monthsOf = (f: Frequency) => FREQUENCIES.find((x) => x.id === f)?.months ?? 3;
export const frequencyLabel = (f: Frequency) => FREQUENCIES.find((x) => x.id === f)?.label ?? f;

export const UNIT_LABEL: Record<PriceUnit, { short: string; per: string }> = {
  sqft: { short: "sq ft", per: "/ sq ft" },
  linear_ft: { short: "linear ft", per: "/ linear ft" },
  each: { short: "", per: "each" },
  flat: { short: "", per: "flat" },
};

/** One line: quantity × unit price, never below the service minimum. Flat prices ignore quantity. */
export function lineTotal(l: Pick<EstimateLine, "unit" | "qty" | "unitPrice" | "minPrice">): number {
  const raw = l.unit === "flat" ? l.unitPrice : l.qty * l.unitPrice;
  return cents(Math.max(raw, l.minPrice || 0));
}

export function describeLine(l: Pick<EstimateLine, "unit" | "qty" | "unitPrice">): string {
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  if (l.unit === "flat") return "Flat rate";
  const qty = l.qty.toLocaleString("en-US");
  if (l.unit === "each") return `${qty} × ${money(l.unitPrice)}`;
  return `${qty} ${UNIT_LABEL[l.unit].short} × ${money(l.unitPrice)}`;
}

/** Extras the customer can add aren't part of the estimate until picked. */
export const requiredLines = <T extends Pick<EstimateLine, "optional">>(lines: T[]) => lines.filter((l) => !l.optional);
export const extraLines = <T extends Pick<EstimateLine, "optional">>(lines: T[]) => lines.filter((l) => !!l.optional);

export const subtotal = (lines: EstimateLine[]) => cents(requiredLines(lines).reduce((s, l) => s + lineTotal(l), 0));

/** Default per-visit maintenance price for a service: the plan % of its full price. */
export const defaultPerVisit = (fullPrice: number, terms: Pick<PlanTerms, "maintenancePct">) =>
  cents((fullPrice * terms.maintenancePct) / 100);

export interface PlanQuote {
  /** Sum over items of per-visit price × visits per year. */
  annual: number;
  /** Bill as often as the most frequent service. */
  billingMonths: number;
  /** Even amount charged each billing date. */
  billingAmount: number;
  /** Discount on today's service for joining. */
  discountPct: number;
  /** Visits over the first year: month offset from today and what's done. */
  visits: { month: number; items: string[] }[];
}

export function quotePlan(items: Pick<PlanItem, "name" | "perVisit" | "frequency">[], terms: PlanTerms): PlanQuote | null {
  if (!items.length) return null;
  const annual = cents(items.reduce((s, i) => s + i.perVisit * (12 / monthsOf(i.frequency)), 0));
  const billingMonths = Math.min(...items.map((i) => monthsOf(i.frequency)));
  const billingAmount = cents(annual / (12 / billingMonths));
  const discountPct = terms.tierEnabled && annual >= terms.tierMinAnnual ? terms.tierPct : terms.discountPct;

  const visits: PlanQuote["visits"] = [];
  for (let m = billingMonths; m <= 12; m += billingMonths) {
    const due = items.filter((i) => m % monthsOf(i.frequency) === 0).map((i) => i.name);
    if (due.length) visits.push({ month: m, items: due });
  }
  return { annual, billingMonths, billingAmount, discountPct, visits };
}

/** A package picked on the estimate: a one-time bundle of services at a discount. */
export interface PackagePick {
  name: string;
  discountPct: number;
  /** Its services priced for this house. Any not already on the estimate are added to today's job. */
  items: EstimateLine[];
}

export interface Totals {
  /** Standard price of today's work (estimate lines + services a package adds). */
  subtotal: number;
  /** Membership join discount (0 when not joining). */
  discountPct: number;
  /** Total taken off today. */
  discount: number;
  /** Part of the discount from the package, and from joining the membership. */
  packageDiscount: number;
  planDiscount: number;
  today: number;
  plan: PlanQuote | null;
  /** Today's work: the estimate lines, then any services the package adds. */
  lines: EstimateLine[];
  /** % off each of `lines`. */
  pct: number[];
  /** Which of `lines` the package covers. */
  covered: boolean[];
}

/**
 * What the customer pays today. A package adds its services and takes its % off
 * those; joining the membership takes its % off today's work. The two never add
 * up: each service gets whichever discount is bigger.
 */
export function totals(allLines: EstimateLine[], planItems: PlanItem[] | null, terms: PlanTerms, pkg: PackagePick | null = null): Totals {
  const lines = requiredLines(allLines);
  const plan = planItems && planItems.length ? quotePlan(planItems, terms) : null;
  const joinPct = plan ? plan.discountPct : 0;
  const inPkg = new Set((pkg?.items ?? []).map((i) => i.serviceId).filter((x): x is string => !!x));
  const all = pkg ? [...lines, ...pkg.items.filter((i) => !i.serviceId || !lines.some((l) => l.serviceId === i.serviceId))] : lines;
  const covered = all.map((l) => !!pkg && !!l.serviceId && inPkg.has(l.serviceId));
  const pct = covered.map((c) => (c ? Math.max(pkg!.discountPct, joinPct) : joinPct));
  let packageDiscount = 0;
  let planDiscount = 0;
  all.forEach((l, i) => {
    const off = cents((lineTotal(l) * pct[i]) / 100);
    if (covered[i] && pkg!.discountPct >= joinPct) packageDiscount += off;
    else planDiscount += off;
  });
  const sub = subtotal(all);
  const discount = cents(packageDiscount + planDiscount);
  return {
    subtotal: sub,
    discountPct: joinPct,
    discount,
    packageDiscount: cents(packageDiscount),
    planDiscount: cents(planDiscount),
    today: cents(sub - discount),
    plan,
    lines: all,
    pct,
    covered,
  };
}

/** Offers saved before packages became one-time bundles had no line prices: ignore those. */
export function usableOffers<T extends { items: unknown[] }>(offers: T[]): T[] {
  return offers.filter((o) => o.items.length > 0 && o.items.every((i) => typeof (i as { unitPrice?: unknown }).unitPrice === "number"));
}

/** Calendar date `months` after `from`, in the business's own terms (same day of month, clamped). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}
