import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { jobPhotos } from "@/lib/jobs/done";
import { isUuid, jpegResponse, photoBytes } from "@/lib/photos/server";

/**
 * A photo on the customer's before & after page. Only that job's before and
 * after photos are served, and only with its secret link token.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (!isUuid(id) || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [job] = await db.select({ id: schema.jobs.id, estimateId: schema.jobs.estimateId }).from(schema.jobs).where(eq(schema.jobs.doneToken, token));
  if (!job) return new Response("Not found", { status: 404 });
  const { before, after } = await jobPhotos(job);
  if (![...before, ...after].some((p) => p.id === id)) return new Response("Not found", { status: 404 });
  const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const b = await photoBytes(id, size);
  return b ? jpegResponse(b, "private, max-age=86400") : new Response("Not found", { status: 404 });
}
