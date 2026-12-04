"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { PHOTO_AREAS, type PhotoArea, type PhotoInfo } from "./areas";
import { isUuid, listContactPhotos } from "./server";

export async function listPhotos(contactId: string): Promise<PhotoInfo[]> {
  await requireUser();
  if (typeof contactId !== "string" || contactId.length < 5 || contactId.length > 64) return [];
  return listContactPhotos(contactId);
}

/** Delete a photo that was never sent to a customer. Sent ones stay in the house's file. */
export async function deletePhoto(id: string): Promise<{ ok?: string; error?: string }> {
  await requireUser();
  if (!isUuid(id)) return { error: "That photo doesn't exist." };
  const db = await getDb();
  const [p] = await db.select({ sentAt: schema.photos.sentAt, contactId: schema.photos.contactId }).from(schema.photos).where(eq(schema.photos.id, id));
  if (!p) return { error: "That photo was already deleted." };
  if (p.sentAt) return { error: "This photo was sent to the customer with an estimate, so it stays in the file as a record." };
  await db.delete(schema.photos).where(eq(schema.photos.id, id));
  revalidatePath(`/customers/${p.contactId}`);
  return { ok: "Photo deleted." };
}

/** Move a photo to another part of the property (before it's been sent to a customer). */
export async function setPhotoArea(id: string, area: PhotoArea): Promise<{ ok?: string; error?: string }> {
  await requireUser();
  if (!isUuid(id) || !PHOTO_AREAS.includes(area)) return { error: "That photo doesn't exist." };
  const db = await getDb();
  const [p] = await db.select({ sentAt: schema.photos.sentAt }).from(schema.photos).where(eq(schema.photos.id, id));
  if (!p) return { error: "That photo was deleted." };
  if (p.sentAt) return { error: "This photo was already sent to the customer, so it stays as it was." };
  await db.update(schema.photos).set({ area }).where(eq(schema.photos.id, id));
  return { ok: "Saved." };
}
