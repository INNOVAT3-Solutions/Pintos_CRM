import { getCurrentUser } from "@/lib/auth";
import { isUuid, jpegResponse, photoBytes } from "@/lib/photos/server";

/** A walkthrough photo for signed-in staff. Photo bytes never change, so they cache for good. */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Not signed in", { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  const size = new URL(req.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const b = await photoBytes(id, size);
  return b ? jpegResponse(b, "private, max-age=31536000, immutable") : new Response("Not found", { status: 404 });
}
