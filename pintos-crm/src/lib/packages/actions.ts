"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { packagesLabelSchema, packagesSchema } from "./types";
import { savePackages } from "./settings";

export async function updatePackages(input: unknown, label: unknown): Promise<{ ok?: string; error?: string }> {
  const me = await requireAdmin();
  const parsed = packagesSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { error: i?.message ?? "Check the packages." };
  }
  const name = packagesLabelSchema.safeParse(label);
  if (!name.success) return { error: name.error.issues[0]?.message ?? "Name the packages section." };
  const names = parsed.data.map((p) => p.name.toLowerCase());
  if (new Set(names).size !== names.length) return { error: "Two packages have the same name." };
  await savePackages(parsed.data, name.data, me.name);
  revalidatePath("/settings/packages");
  revalidatePath("/settings");
  return { ok: "Saved. New estimates use these packages; estimates already sent keep what they offered." };
}
