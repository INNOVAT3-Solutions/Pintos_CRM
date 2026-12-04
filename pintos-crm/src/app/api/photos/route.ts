import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { PHOTO_AREAS, type PhotoArea, type PhotoInfo } from "@/lib/photos/areas";
import { isUuid } from "@/lib/photos/server";

/**
 * Upload one walkthrough photo. The phone already resized it to a JPEG
 * (≤ 1280 px) plus a thumbnail, so requests stay small.
 */
export const dynamic = "force-dynamic";

const MAX_FULL = 3_000_000;
const MAX_THUMB = 400_000;
const bad = (error: string, status = 400) => Response.json({ error }, { status });
const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return bad("Not signed in", 401);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return bad("Couldn't read the upload.");
  }
  const contactId = String(form.get("contactId") ?? "");
  const area = String(form.get("area") ?? "") as PhotoArea;
  const estimateId = String(form.get("estimateId") ?? "") || null;
  /** A photo for this job: "before" (on arrival) or "after" (the default, when the work is done). */
  const jobId = String(form.get("jobId") ?? "") || null;
  const stage = form.get("stage") === "before" ? "before" : "after";
  const width = Math.round(Number(form.get("width")));
  const height = Math.round(Number(form.get("height")));
  const full = form.get("full");
  const thumb = form.get("thumb");
  if (!PHOTO_AREAS.includes(area)) return bad("Pick which area the photo shows.");
  if (!(full instanceof Blob) || !(thumb instanceof Blob)) return bad("No photo in the upload.");
  if (full.size > MAX_FULL || thumb.size > MAX_THUMB) return bad("That photo is too large.");
  if (!(width > 0 && width <= 4000 && height > 0 && height <= 4000)) return bad("Couldn't read the photo size.");
  const data = Buffer.from(await full.arrayBuffer());
  const small = Buffer.from(await thumb.arrayBuffer());
  if (!isJpeg(data) || !isJpeg(small)) return bad("Photos must be JPEG.");

  const db = await getDb();
  const [contact] = await db.select({ id: schema.ghlContacts.id }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, contactId));
  if (!contact) return bad("Pick the customer first.");
  let estimateNumber: number | null = null;
  if (estimateId) {
    if (!isUuid(estimateId)) return bad("That estimate doesn't exist.");
    const [est] = await db
      .select({ number: schema.estimates.number, status: schema.estimates.status })
      .from(schema.estimates)
      .where(and(eq(schema.estimates.id, estimateId), eq(schema.estimates.contactId, contactId)));
    if (!est) return bad("That estimate doesn't exist.");
    if (est.status === "accepted" || est.status === "declined") return bad(`This estimate was already ${est.status}. Start a new one for new photos.`);
    estimateNumber = est.number;
  }

  if (jobId) {
    if (!isUuid(jobId)) return bad("That job doesn't exist.");
    const [job] = await db
      .select({ status: schema.jobs.status, doneSentAt: schema.jobs.doneSentAt })
      .from(schema.jobs)
      .where(and(eq(schema.jobs.id, jobId), eq(schema.jobs.contactId, contactId)));
    if (!job) return bad("That job doesn't exist.");
    if (job.doneSentAt) return bad("The before & after photos were already sent to the customer.");
  }

  const [row] = await db
    .insert(schema.photos)
    .values({ contactId, estimateId: jobId ? null : estimateId, jobId, stage: jobId ? stage : null, area, data, thumb: small, width, height, bytes: data.length, createdById: user.id, createdByName: user.name })
    .returning({ id: schema.photos.id, createdAt: schema.photos.createdAt });
  const info: PhotoInfo = {
    id: row.id,
    area,
    caption: "",
    estimateId,
    estimateNumber,
    sent: false,
    createdByName: user.name,
    createdAt: row.createdAt.toISOString(),
  };
  return Response.json(info);
}
