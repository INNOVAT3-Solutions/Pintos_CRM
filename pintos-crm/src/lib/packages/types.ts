/**
 * Packages (Silver / Gold / Platinum …): one-time bundles of services at a
 * discount. Not recurring — the membership plan is the recurring part.
 * Shared by the browser and the server, so nothing here may import server-only code.
 */
import { z } from "zod";
import type { EstimateLine, PlanPackageSnapshot, PlanTerms, PriceUnit } from "@/lib/db/schema";

export const packageSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(2, "Name the package").max(40),
  /** % off each service in the package, on today's job. */
  discountPct: z.number().min(0).max(80),
  /** One line under the name, e.g. "The whole outside, top to bottom." */
  tagline: z.string().trim().max(160),
  /** Perks and offers shown to the homeowner, one per line. */
  features: z.array(z.string().trim().min(1).max(160)).max(15),
  /** Services included. Quantities come from the estimate or the property's measurements. */
  items: z.array(z.object({ serviceId: z.string().uuid() })).max(20),
  active: z.boolean(),
});

export type CarePackage = z.infer<typeof packageSchema>;

export const packagesSchema = z.array(packageSchema).max(8);

/** What the packages are called on estimates and in the CRM, e.g. "Service packages". */
export const packagesLabelSchema = z.string().trim().min(2, "Name the packages section").max(40);
export const DEFAULT_PACKAGES_LABEL = "Service packages";

/** Starting point: only names and discounts. Nick fills in services and perks in Settings. */
export const DEFAULT_PACKAGES: CarePackage[] = [
  { id: "bronze", name: "Bronze", discountPct: 10, tagline: "", features: [], items: [], active: true },
  { id: "silver", name: "Silver", discountPct: 15, tagline: "", features: [], items: [], active: true },
  { id: "gold", name: "Gold", discountPct: 20, tagline: "", features: [], items: [], active: true },
];

export const snapshotOf = (p: CarePackage): PlanPackageSnapshot => ({
  id: p.id,
  name: p.name,
  discountPct: p.discountPct,
  features: p.features,
  tagline: p.tagline,
});

/** Plan name for documents; old estimates could carry a package in their plan terms. */
export const planTitle = (planName: string, terms: Pick<PlanTerms, "package">) =>
  terms.package ? `${planName} — ${terms.package.name}` : planName;

/** Price after a % discount. */
export const memberPrice = (full: number, discountPct: number) => Math.round(full * (100 - discountPct)) / 100;

/** How one service is priced at this property: from the estimate line or the measurements. */
export interface PricedService {
  serviceId: string;
  name: string;
  unit: PriceUnit;
  qty: number;
  unitPrice: number;
  minPrice: number;
}

/**
 * A package's services priced for this property, as estimate lines at their
 * standard price (the package discount is applied when totals are worked out).
 * `price` returns null for a service with no size here or no longer on the price list (skipped).
 */
export function offerItems(pkg: Pick<CarePackage, "items">, price: (serviceId: string) => PricedService | null): EstimateLine[] {
  const out: EstimateLine[] = [];
  for (const it of pkg.items) {
    const s = price(it.serviceId);
    if (!s) continue;
    out.push({ serviceId: s.serviceId, name: s.name, unit: s.unit, qty: s.qty, unitPrice: s.unitPrice, minPrice: s.minPrice, description: "" });
  }
  return out;
}
