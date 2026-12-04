import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate, EstimateLine, OptionStatus, PropertyOption } from "@/lib/db/schema";

/*
 * Property options: services priced for a house that the customer hasn't
 * bought yet (from a walkthrough, or left over from a declined estimate).
 * Server-only rules; the "use server" actions are in ./actions.
 */

export async function listOptions(contactId: string): Promise<PropertyOption[]> {
  const db = await getDb();
  return db
    .select()
    .from(schema.propertyOptions)
    .where(and(eq(schema.propertyOptions.contactId, contactId), ne(schema.propertyOptions.status, "dismissed")))
    .orderBy(desc(schema.propertyOptions.createdAt));
}

/** Estimate lines for the chosen options of one customer (for "follow-up estimate from these"). */
export async function optionLinesFor(contactId: string, ids: string[]): Promise<{ ids: string[]; lines: EstimateLine[] }> {
  const clean = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 40);
  if (!clean.length) return { ids: [], lines: [] };
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.propertyOptions)
    .where(and(eq(schema.propertyOptions.contactId, contactId), inArray(schema.propertyOptions.id, clean)));
  const open = rows.filter((r) => r.status !== "accepted" && r.status !== "dismissed");
  return {
    ids: open.map((r) => r.id),
    lines: open.map((r) => ({
      serviceId: r.serviceId,
      name: r.name,
      unit: r.unit,
      qty: r.qty,
      unitPrice: r.unitPrice,
      minPrice: r.minPrice,
      description: r.note,
    })),
  };
}

export async function markOptions(ids: string[], status: OptionStatus) {
  if (!ids.length) return;
  const db = await getDb();
  await db.update(schema.propertyOptions).set({ status, updatedAt: new Date() }).where(inArray(schema.propertyOptions.id, ids));
}

/**
 * A declined estimate's services go on the house profile as declined options,
 * so Nick can offer them again (e.g. at a member discount after a later job).
 * Options the estimate was built from are just marked declined.
 */
export async function saveDeclinedAsOptions(est: Estimate) {
  const db = await getDb();
  await markOptions(est.optionIds, "declined");
  const fromOptions = est.optionIds.length
    ? await db.select().from(schema.propertyOptions).where(inArray(schema.propertyOptions.id, est.optionIds))
    : [];
  const covered = new Set(fromOptions.map((o) => o.serviceId ?? o.name));
  const rows = est.lines
    .filter((l) => !covered.has(l.serviceId ?? l.name))
    .map((l) => ({
      contactId: est.contactId,
      address: est.propertyAddress,
      serviceId: l.serviceId,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      unitPrice: l.unitPrice,
      minPrice: l.minPrice,
      note: l.description,
      status: "declined" as const,
      source: "estimate" as const,
      estimateId: est.id,
      staffName: "Estimate #" + est.number,
    }));
  if (rows.length) await db.insert(schema.propertyOptions).values(rows);
}

/**
 * After the customer accepts: options the estimate was built from are marked bought
 * when they made it into the final work, otherwise declined. Extras the customer
 * skipped are kept on the house profile as declined options, to offer again.
 */
export async function settleOptionsOnAccept(est: Estimate, finalLines: EstimateLine[], skipped: EstimateLine[]) {
  const db = await getDb();
  const key = (x: { serviceId: string | null; name: string }) => x.serviceId ?? x.name.trim().toLowerCase();
  const bought = new Set(finalLines.map(key));
  const fromOptions = est.optionIds.length
    ? await db.select().from(schema.propertyOptions).where(inArray(schema.propertyOptions.id, est.optionIds))
    : [];
  await markOptions(fromOptions.filter((o) => bought.has(key(o))).map((o) => o.id), "accepted");
  await markOptions(fromOptions.filter((o) => !bought.has(key(o))).map((o) => o.id), "declined");
  const covered = new Set(fromOptions.map(key));
  const rows = skipped
    .filter((l) => !covered.has(key(l)))
    .map((l) => ({
      contactId: est.contactId,
      address: est.propertyAddress,
      serviceId: l.serviceId,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      unitPrice: l.unitPrice,
      minPrice: l.minPrice,
      note: l.description,
      status: "declined" as const,
      source: "estimate" as const,
      estimateId: est.id,
      staffName: "Estimate #" + est.number,
    }));
  if (rows.length) await db.insert(schema.propertyOptions).values(rows);
}
