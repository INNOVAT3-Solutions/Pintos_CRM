import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate } from "@/lib/db/schema";
import { addMonths, extraLines, requiredLines, usableOffers } from "./pricing";
import { getPlanSettings } from "./settings";
import { planTitle } from "@/lib/packages/types";
import { getPackagesLabel } from "@/lib/packages/settings";
import { estimatePhotos } from "@/lib/photos/server";
import { publicPhotoUrl } from "@/lib/photos/areas";
import { getAcceptanceSettings } from "./acceptance";
import { paymentState } from "@/lib/payments/server";

/**
 * Props for the homeowner's estimate page, built the same way for the real
 * page (/e/<token>) and for staff's preview, so the preview can't drift.
 */
export async function customerViewProps(est: Estimate) {
  const db = await getDb();
  const [[contact], settings, photos, packagesLabel, acceptance, pay] = await Promise.all([
    db.select({ firstName: schema.ghlContacts.firstName, name: schema.ghlContacts.name }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId)),
    getPlanSettings(),
    estimatePhotos(est),
    getPackagesLabel(),
    getAcceptanceSettings(),
    // Accepted: is today's job paid, and if not, the pay link (the online invoice or the manual link).
    getAcceptanceSettings().then((a) => paymentState(est, a.paymentLink)),
  ]);
  const monthName = (offset: number) =>
    new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" }).format(addMonths(new Date(), offset));

  return {
    token: est.publicToken,
    number: est.number,
    firstName: contact?.firstName || contact?.name.split(" ")[0] || "there",
    address: est.propertyAddress,
    status: est.status,
    lines: requiredLines(est.lines),
    /** Extras the customer can tick to add (none once accepted: picked ones are in the lines by then). */
    extras: est.status === "accepted" ? [] : extraLines(est.lines),
    notes: est.notes,
    planOffered: est.planOffered,
    planItems: est.planItems,
    // Once accepted, the picked package's services are in the lines; the offers no longer matter.
    packageOffers: est.status === "accepted" ? [] : usableOffers(est.packageOffers),
    packagesLabel,
    terms: est.terms,
    planName: planTitle(settings.planName, est.terms),
    choice: est.choice,
    photos: photos.map((ph) => ({ ...ph, thumb: publicPhotoUrl(est.publicToken, ph.id, "thumb"), full: publicPhotoUrl(est.publicToken, ph.id) })),
    termsText: acceptance.termsText || null,
    // Shown again if they come back to the link after accepting.
    payUrl: pay.payUrl,
    paid: pay.paid,
    monthNames: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => [m, monthName(m)])),
  };
}
