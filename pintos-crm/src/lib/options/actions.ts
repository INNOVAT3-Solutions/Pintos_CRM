"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";

export interface OptionResult {
  ok?: string;
  error?: string;
}

const addSchema = z.object({
  contactId: z.string().min(5),
  serviceId: z.string().uuid("Pick a service"),
  qty: z.number().min(0).max(10_000_000),
  unitPrice: z.number().min(0).max(1_000_000),
  note: z.string().trim().max(300),
});

/** Add a service Nick priced on the walkthrough to the house profile. */
export async function addOption(input: z.infer<typeof addSchema>): Promise<OptionResult> {
  const user = await requireUser();
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the option." };
  const v = parsed.data;
  const db = await getDb();
  const [[service], [contact]] = await Promise.all([
    db.select().from(schema.services).where(eq(schema.services.id, v.serviceId)),
    db.select({ id: schema.ghlContacts.id, address1: schema.ghlContacts.address1 }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, v.contactId)),
  ]);
  if (!service) return { error: "That service isn't on the price list anymore." };
  if (!contact) return { error: "That customer isn't in GHL anymore." };
  await db.insert(schema.propertyOptions).values({
    contactId: v.contactId,
    address: contact.address1,
    serviceId: service.id,
    name: service.name,
    unit: service.unit,
    qty: service.unit === "flat" ? 1 : v.qty,
    unitPrice: v.unitPrice,
    minPrice: service.minPrice,
    note: v.note,
    status: "open",
    source: "walkthrough",
    staffName: user.name,
  });
  await db.insert(schema.activity).values({
    staffId: user.id,
    staffName: user.name,
    action: "option.add",
    contactId: v.contactId,
    summary: `Added ${service.name} to the property's options`,
  });
  revalidatePath(`/customers/${v.contactId}`);
  return { ok: `${service.name} saved to the property.` };
}

const statusSchema = z.enum(["open", "offered", "declined", "accepted", "dismissed"]);

export async function setOptionStatus(id: string, status: z.infer<typeof statusSchema>): Promise<OptionResult> {
  await requireUser();
  if (!z.string().uuid().safeParse(id).success || !statusSchema.safeParse(status).success) return { error: "Invalid option." };
  const db = await getDb();
  const [row] = await db
    .update(schema.propertyOptions)
    .set({ status, updatedAt: new Date() })
    .where(eq(schema.propertyOptions.id, id))
    .returning({ contactId: schema.propertyOptions.contactId });
  if (!row) return { error: "That option no longer exists." };
  revalidatePath(`/customers/${row.contactId}`);
  return { ok: status === "dismissed" ? "Removed." : "Updated." };
}
