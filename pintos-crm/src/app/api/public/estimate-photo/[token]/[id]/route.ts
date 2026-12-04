import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isUuid, jpegResponse, photoBytes } from "@/lib/photos/server";

/**
 * A photo on the homeowner's estimate. Only photos the estimate shows are
 * served, and only with that estimate's secret link token.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (!isUuid(id) || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [est] = await db.select({ photoIds: schema.estimates.photoIds }).from(schema.estimates).where(eq(schema.estimates.publicToken, token));
  if (!est?.photoIds.includes(id)) return new Response("Not found", { status: 404 });
  const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const b = await photoBytes(id, size);
  return b ? jpegResponse(b, "private, max-age=86400") : new Response("Not found", { status: 404 });
}
