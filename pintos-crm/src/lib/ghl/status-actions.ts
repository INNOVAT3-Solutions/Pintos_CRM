"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { clearGhlStatusCache } from "./status";

/** Settings → Recheck: forget the cached GHL status so the page checks again. */
export async function recheckGhlStatus() {
  await requireUser();
  clearGhlStatusCache();
  revalidatePath("/settings");
}
