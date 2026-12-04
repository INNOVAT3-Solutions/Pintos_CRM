import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate, Job } from "@/lib/db/schema";
import { ghl, locationId } from "@/lib/ghl/client";
import { sendSms } from "@/lib/ghl/conversations";
import { getMessageSettings } from "./settings";

/** GHL tag on the crew's own contacts, so they're kept out of the customer list. */
export const TEAM_TAG = "pintos-team";

/** +1XXXXXXXXXX for a US number typed any way; other lengths are passed through with a +. */
export const e164 = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `+1${d}` : `+${d}`;
};

/**
 * GHL can only text a contact, so each person on the crew list is a GHL contact tagged
 * "pintos-team". Upsert finds them by phone (or creates them), so it's safe to call every time.
 */
async function crewContactId(name: string, phone: string): Promise<string> {
  const [firstName, ...rest] = name.trim().split(/\s+/);
  const d = await ghl<{ contact: { id: string } }>("/contacts/upsert", {
    method: "POST",
    body: { locationId: locationId(), firstName, lastName: rest.join(" ") || undefined, phone: e164(phone), tags: [TEAM_TAG], source: "Pinto's CRM crew alerts" },
  });
  return d.contact.id;
}

export const fillCrewText = (text: string, v: Record<"name" | "customer" | "number" | "services" | "address" | "link", string>) =>
  text.replace(/\{(name|customer|number|services|address|link)\}/g, (_, k: keyof typeof v) => v[k]);

/**
 * A customer just accepted: text everyone on the crew list (Settings → Automatic texts)
 * with who it is, what they bought and a link to the job in the CRM. Failures are logged
 * on the customer's activity, never shown to the customer.
 */
export async function textCrewAboutAcceptance(est: Estimate, job: Job | null, origin: string): Promise<void> {
  const { crewAlert } = await getMessageSettings();
  if (!crewAlert.enabled || !crewAlert.recipients.length) return;
  const db = await getDb();
  const [c] = await db.select({ name: schema.ghlContacts.name }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId));
  const link = job ? `${origin}/jobs/${job.id}` : `${origin}/customers/${est.contactId}`;
  const services = est.lines.map((l) => l.name).join(", ");

  const failed: string[] = [];
  for (const r of crewAlert.recipients) {
    try {
      const id = await crewContactId(r.name, r.phone);
      const text = fillCrewText(crewAlert.text, {
        name: r.name.trim().split(/\s+/)[0],
        customer: c?.name ?? "A customer",
        number: String(est.number),
        services,
        address: est.propertyAddress ?? "address on file",
        link,
      });
      await sendSms(id, text);
    } catch (e) {
      failed.push(`${r.name} (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  await db.insert(schema.activity).values({
    staffName: "CRM",
    action: "crew.alert",
    contactId: est.contactId,
    summary: failed.length
      ? `Couldn't text ${failed.join("; ")} about estimate #${est.number}.`
      : `Texted ${crewAlert.recipients.map((r) => r.name).join(", ")} about estimate #${est.number}.`,
  });
}
