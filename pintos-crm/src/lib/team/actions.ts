"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";

const input = z.object({
  ghlUserId: z.string().regex(/^[A-Za-z0-9]{10,40}$/),
  displayName: z.string().trim().max(60, "Keep the name under 60 characters."),
  /** A JPEG data URL made in the browser (≤ ~400 KB), "" to remove the photo, or undefined to keep it. */
  photo: z
    .string()
    .max(560_000, "That photo is too large. Try a smaller one.")
    .refine((p) => p === "" || /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p), "Photos must be JPEG images.")
    .optional(),
});

/** How a crew member appears to customers: name and photo on the confirm page and in texts. */
export async function saveTeamProfile(raw: z.infer<typeof input>): Promise<{ ok?: string; error?: string }> {
  await requireAdmin();
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { ghlUserId, displayName, photo } = parsed.data;
  const db = await getDb();
  const [user] = await db.select({ id: schema.ghlUsers.id }).from(schema.ghlUsers).where(eq(schema.ghlUsers.id, ghlUserId));
  if (!user) return { error: "That person isn't a GHL user anymore." };

  const photoPatch = photo === undefined ? {} : { photo: photo || null, photoUpdatedAt: photo ? new Date() : null };
  await db
    .insert(schema.teamProfiles)
    .values({ ghlUserId, displayName: displayName || null, ...photoPatch, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.teamProfiles.ghlUserId,
      set: { displayName: displayName || null, ...photoPatch, updatedAt: new Date() },
    });
  revalidatePath("/team");
  return { ok: photo === "" ? "Photo removed." : "Saved. Customers will see this on their confirmation." };
}
