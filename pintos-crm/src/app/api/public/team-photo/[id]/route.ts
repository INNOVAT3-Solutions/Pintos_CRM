import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * A crew member's photo, public on purpose: it's shown to customers on their
 * confirm page and attached to texts (GHL downloads it from here). URLs carry
 * ?v=<updated time>, so they can be cached for a long time.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [p] = await db.select({ photo: schema.teamProfiles.photo }).from(schema.teamProfiles).where(eq(schema.teamProfiles.ghlUserId, id));
  const m = p?.photo?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), {
    headers: {
      "Content-Type": m[1],
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
