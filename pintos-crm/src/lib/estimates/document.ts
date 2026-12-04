import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate } from "@/lib/db/schema";
import { PROPERTY_ADDRESS_KEY } from "@/lib/crm/fields";
import { businessProfile, type BusinessProfile } from "@/lib/ghl/estimates";
import { getPlanSettings } from "./settings";
import { planTitle } from "@/lib/packages/types";
import { getPackagesLabel } from "@/lib/packages/settings";
import { customerLink } from "./server";
import { estimatePhotos } from "@/lib/photos/server";
import { publicPhotoUrl, type PhotoArea } from "@/lib/photos/areas";

/** Everything the estimate document (PDF view) shows, gathered in one place. */
export interface EstimateDoc {
  est: Estimate;
  business: BusinessProfile;
  customer: { name: string; email: string | null; phone: string | null; mailing: string | null };
  serviceAddress: string | null;
  issued: Date;
  planName: string;
  /** What the packages are called (Settings). */
  packagesLabel: string;
  link: string | null;
  /** Photos of the work areas (thumbnail URLs on the estimate's link). */
  photos: { id: string; area: PhotoArea; thumb: string }[];
}

const FALLBACK_BUSINESS: BusinessProfile = { name: "Pinto's Pressure Washing", phone: null, email: null, website: null, address: null };

export async function loadEstimateDoc(est: Estimate): Promise<EstimateDoc> {
  const db = await getDb();
  const [[c], [addrField], settings, business, photos, packagesLabel] = await Promise.all([
    db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId)),
    db.select({ id: schema.ghlCustomFields.id }).from(schema.ghlCustomFields).where(eq(schema.ghlCustomFields.fieldKey, PROPERTY_ADDRESS_KEY)),
    getPlanSettings(),
    businessProfile().catch(() => FALLBACK_BUSINESS),
    estimatePhotos(est),
    getPackagesLabel(),
  ]);
  const mailing = c ? [c.address1, c.city, [c.state, c.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null : null;
  const prop = c && addrField ? c.custom[addrField.id] : null;
  const issued = est.sentAt ?? est.createdAt;
  return {
    est,
    business,
    customer: { name: c?.name ?? "Customer", email: c?.email ?? null, phone: c?.phone ?? null, mailing },
    serviceAddress: est.propertyAddress || (typeof prop === "string" && prop.trim()) || mailing,
    issued,
    planName: planTitle(settings.planName, est.terms),
    packagesLabel,
    link: est.status === "draft" ? null : await customerLink(est),
    photos: photos.map((ph) => ({ id: ph.id, area: ph.area, thumb: publicPhotoUrl(est.publicToken, ph.id, "thumb") })),
  };
}
