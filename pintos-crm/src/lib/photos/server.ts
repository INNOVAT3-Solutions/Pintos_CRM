import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate } from "@/lib/db/schema";
import { PHOTO_AREAS, type PhotoArea, type PhotoInfo } from "./areas";

const sortByArea = <T extends { area: PhotoArea }>(list: T[]) => [...list].sort((a, b) => PHOTO_AREAS.indexOf(a.area) - PHOTO_AREAS.indexOf(b.area));

/** Every photo of a house, newest first, without the image bytes. */
export async function listContactPhotos(contactId: string): Promise<PhotoInfo[]> {
  const db = await getDb();
  const p = schema.photos;
  const rows = await db
    .select({
      id: p.id,
      area: p.area,
      caption: p.caption,
      estimateId: p.estimateId,
      estimateNumber: schema.estimates.number,
      sentAt: p.sentAt,
      createdByName: p.createdByName,
      createdAt: p.createdAt,
    })
    .from(p)
    .leftJoin(schema.estimates, eq(schema.estimates.id, p.estimateId))
    .where(eq(p.contactId, contactId))
    .orderBy(desc(p.createdAt));
  return rows.map((r) => ({ ...r, sent: !!r.sentAt, createdAt: r.createdAt.toISOString() }));
}

/** The photos an estimate shows, in its order (photos deleted since are skipped). */
export async function estimatePhotos(est: Pick<Estimate, "photoIds">): Promise<{ id: string; area: PhotoArea; caption: string }[]> {
  if (!est.photoIds.length) return [];
  const db = await getDb();
  const rows = await db
    .select({ id: schema.photos.id, area: schema.photos.area, caption: schema.photos.caption })
    .from(schema.photos)
    .where(inArray(schema.photos.id, est.photoIds));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return est.photoIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
}

/** Keep only ids of photos of this house, in the given order. */
export async function ownPhotoIds(contactId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const db = await getDb();
  const rows = await db
    .select({ id: schema.photos.id })
    .from(schema.photos)
    .where(and(eq(schema.photos.contactId, contactId), inArray(schema.photos.id, ids)));
  const ok = new Set(rows.map((r) => r.id));
  return [...new Set(ids)].filter((id) => ok.has(id));
}

/** Photos taken before the estimate was first saved now belong to it. */
export async function claimPhotos(estimateId: string, ids: string[]) {
  if (!ids.length) return;
  const db = await getDb();
  await db
    .update(schema.photos)
    .set({ estimateId })
    .where(and(inArray(schema.photos.id, ids), isNull(schema.photos.estimateId)));
}

/** The customer has (or is about to have) seen these: keep them for good. */
export async function markPhotosSent(ids: string[]) {
  if (!ids.length) return;
  const db = await getDb();
  await db
    .update(schema.photos)
    .set({ sentAt: new Date() })
    .where(and(inArray(schema.photos.id, ids), isNull(schema.photos.sentAt)));
}

/** JPEG bytes for one photo. */
export async function photoBytes(id: string, size: "full" | "thumb"): Promise<Buffer | null> {
  const db = await getDb();
  const col = size === "thumb" ? schema.photos.thumb : schema.photos.data;
  const [r] = await db.select({ b: col }).from(schema.photos).where(eq(schema.photos.id, id));
  return r?.b ?? null;
}

export const jpegResponse = (b: Buffer, cache: string) =>
  new Response(new Uint8Array(b), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": cache, "X-Content-Type-Options": "nosniff", "Content-Length": String(b.length) },
  });

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export interface PhotoFileGroup {
  key: string;
  /** Estimate this group is for (null = photos not on any estimate). */
  estimate: { id: string; number: number; status: string; date: string } | null;
  /** onEstimate: shown on that estimate (what the customer saw, once sent). */
  photos: (PhotoInfo & { onEstimate: boolean })[];
}

/**
 * The house's photo file: one group per estimate (what it shows, plus photos
 * taken for it that were left off), newest first, then photos on no estimate.
 */
export async function photoFile(contactId: string): Promise<PhotoFileGroup[]> {
  const db = await getDb();
  const [list, ests] = await Promise.all([
    listContactPhotos(contactId),
    db
      .select({
        id: schema.estimates.id,
        number: schema.estimates.number,
        status: schema.estimates.status,
        photoIds: schema.estimates.photoIds,
        createdAt: schema.estimates.createdAt,
        sentAt: schema.estimates.sentAt,
      })
      .from(schema.estimates)
      .where(eq(schema.estimates.contactId, contactId))
      .orderBy(desc(schema.estimates.createdAt)),
  ]);
  if (!list.length) return [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const used = new Set<string>();
  const groups: PhotoFileGroup[] = [];
  for (const e of ests) {
    const on = e.photoIds.map((id) => byId.get(id)).filter((p): p is PhotoInfo => !!p);
    const off = list.filter((p) => p.estimateId === e.id && !e.photoIds.includes(p.id));
    if (!on.length && !off.length) continue;
    [...on, ...off].forEach((p) => used.add(p.id));
    groups.push({
      key: e.id,
      estimate: { id: e.id, number: e.number, status: e.status, date: (e.sentAt ?? e.createdAt).toISOString() },
      photos: [...sortByArea(on).map((p) => ({ ...p, onEstimate: true })), ...sortByArea(off).map((p) => ({ ...p, onEstimate: false }))],
    });
  }
  const loose = list.filter((p) => !used.has(p.id));
  if (loose.length) groups.push({ key: "loose", estimate: null, photos: sortByArea(loose).map((p) => ({ ...p, onEstimate: false })) });
  return groups;
}
