import "server-only";
import type { Surface } from "@/lib/db/schema";
import { listServices } from "@/lib/estimates/settings";
import { measurePrefill } from "@/lib/estimates/server";
import { getPackages } from "@/lib/packages/settings";
import { ago } from "@/lib/format";
import { listOptions } from "./server";

/** Everything the "walkthrough options" card needs, for the customer page and the job page. */
export async function optionsCardProps(contactId: string) {
  const [options, services, prefill, packages] = await Promise.all([
    listOptions(contactId),
    listServices({ activeOnly: true }),
    measurePrefill(contactId),
    getPackages({ activeOnly: true }),
  ]);
  const measured: Partial<Record<Surface, number>> = {};
  for (const [k, v] of Object.entries(prefill.bySurface)) if (v) measured[k as Surface] = v.sqft;
  return {
    contactId,
    options: options.map((o) => ({
      id: o.id,
      serviceId: o.serviceId,
      name: o.name,
      unit: o.unit,
      qty: o.qty,
      unitPrice: o.unitPrice,
      minPrice: o.minPrice,
      note: o.note,
      status: o.status,
      source: o.source,
      staffName: o.staffName,
      created: ago(o.createdAt),
    })),
    services: services.map((s) => ({ id: s.id, name: s.name, unit: s.unit, price: s.price, minPrice: s.minPrice, measureSurface: s.measureSurface })),
    measured,
    packages: packages.map((p) => ({ name: p.name, discountPct: p.discountPct, serviceIds: p.items.map((i) => i.serviceId) })),
  };
}
