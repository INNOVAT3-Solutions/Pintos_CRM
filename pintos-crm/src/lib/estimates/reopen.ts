"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { GhlError } from "@/lib/ghl/client";
import { updateAppointment } from "@/lib/ghl/calendars";
import { deleteGhlEstimate, deleteSchedule, invoiceStatus, voidInvoice } from "@/lib/ghl/invoices";
import { markOptions } from "@/lib/options/server";
import { subtotal } from "./pricing";
import { moveDealForEstimate } from "./server";

export interface ReopenResult {
  ok?: string;
  error?: string;
}

const errText = (e: unknown) => (e instanceof GhlError ? `GHL ${e.status}` : e instanceof Error ? e.message : "unknown error");

/**
 * Undo a customer's acceptance (or decline) so the estimate can be changed and sent again.
 * Admin only. Undoes what accepting did: voids the unpaid GHL invoice (first, so the old pay
 * link dies; if that fails nothing else is touched), cancels and deletes the jobs it made
 * (only if none was started), deletes the GHL estimate and plan schedule it made, moves the
 * deal back to Estimate Sent, and puts the estimate back to draft with the same customer link.
 * Refuses once anything was paid or worked.
 */
export async function reopenEstimate(id: string): Promise<ReopenResult> {
  const user = await requireAdmin();
  if (!z.string().uuid().safeParse(id).success) return { error: "Unknown estimate." };
  const db = await getDb();
  const [est] = await db.select().from(schema.estimates).where(eq(schema.estimates.id, id));
  if (!est) return { error: "That estimate no longer exists." };
  if (est.status !== "accepted" && est.status !== "declined") return { error: "Only an accepted or declined estimate can be reopened." };
  if (est.paidAt) return { error: "This estimate was paid, so it can't be reopened. Refund it in GHL first, or make a new estimate." };

  const jobs = await db.select().from(schema.jobs).where(eq(schema.jobs.estimateId, est.id));
  const worked = jobs.find((j) => j.startedAt || j.completedAt || j.status === "in_progress" || j.status === "completed");
  if (worked) return { error: `Job #${worked.number} from this estimate was already started, so it can't be reopened.` };

  // 1) The invoice first: an open pay link must not survive the reopen.
  if (est.ghlInvoiceId) {
    try {
      const s = await invoiceStatus(est.ghlInvoiceId);
      if (s.status === "paid" || s.status === "partially_paid" || s.status === "payment_processing" || s.amountPaid > 0) {
        return { error: "The customer has paid (or is paying) the GHL invoice, so it can't be reopened. Refund it in GHL first." };
      }
      if (s.status !== "void") await voidInvoice(est.ghlInvoiceId);
    } catch (e) {
      return { error: `Couldn't void the GHL invoice (${errText(e)}), so nothing was changed. Try again, or void it in GHL first.` };
    }
  }

  const problems: string[] = [];
  const [contact] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId));

  // 2) The jobs it made: cancel their GHL appointments, then delete them (their reminder texts go with them).
  for (const j of jobs) {
    if (j.appointmentId) {
      try {
        await updateAppointment(j.appointmentId, { status: "cancelled" });
      } catch (e) {
        problems.push(`job #${j.number}'s appointment not cancelled (${errText(e)})`);
      }
    }
  }
  if (jobs.length) await db.delete(schema.jobs).where(inArray(schema.jobs.id, jobs.map((j) => j.id)));

  // 3) What accepting made in GHL.
  if (est.ghlScheduleId) {
    try {
      await deleteSchedule(est.ghlScheduleId);
    } catch (e) {
      problems.push(`plan schedule not deleted in GHL (${errText(e)})`);
    }
  }
  if (est.ghlEstimateId) {
    try {
      await deleteGhlEstimate(est.ghlEstimateId);
    } catch (e) {
      problems.push(`accepted estimate not deleted in GHL (${errText(e)}): delete it there by hand`);
    }
  }

  // 4) Back to how it was before the customer answered. Original lines when we have them
  //    (saved at acceptance since 2026-12-04); otherwise what they accepted, to review before sending.
  const lines = est.choice?.linesBefore?.length ? est.choice.linesBefore : est.lines;
  await db
    .update(schema.estimates)
    .set({
      status: "draft",
      choice: null,
      decidedAt: null,
      lines,
      ghlEstimateId: null,
      ghlScheduleId: null,
      ghlInvoiceId: null,
      payUrl: null,
      payMode: null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.estimates.id, est.id), inArray(schema.estimates.status, ["accepted", "declined"])));

  // Options from the house profile go back to "offered"; the declined ones the acceptance added are removed.
  await markOptions(est.optionIds, "offered");
  await db
    .delete(schema.propertyOptions)
    .where(and(eq(schema.propertyOptions.estimateId, est.id), eq(schema.propertyOptions.source, "estimate"), eq(schema.propertyOptions.status, "declined")));

  if (contact && est.status === "accepted") {
    try {
      await moveDealForEstimate(est, contact.name, /estimate\s*sent/i, subtotal(lines));
    } catch (e) {
      problems.push(`deal not moved back (${errText(e)})`);
    }
  }

  const joined = est.choice?.joinedPlan;
  await db.insert(schema.activity).values({
    staffId: user.id,
    staffName: user.name,
    action: "estimate.reopen",
    contactId: est.contactId,
    summary:
      `Reopened estimate #${est.number} (was ${est.status}${est.choice?.signedName ? ` by ${est.choice.signedName}` : ""})` +
      (jobs.length ? `; removed job${jobs.length > 1 ? "s" : ""} ${jobs.map((j) => `#${j.number}`).join(", ")}` : "") +
      (problems.length ? `. Problems: ${problems.join("; ")}` : ""),
  });

  revalidatePath(`/estimates/${est.id}`);
  revalidatePath("/estimates");
  revalidatePath("/jobs");
  revalidatePath(`/customers/${est.contactId}`);

  const notes = [
    "Reopened. It's a draft again: check it, then Send. The customer's link stays the same and works again once it's sent.",
    !est.choice?.linesBefore?.length && est.status === "accepted"
      ? "The lines are what they accepted (picked extras and package services included); add back anything they skipped."
      : "",
    joined ? "They had joined the membership: their GHL plan fields/tag weren't changed; they're set again if they join on the next acceptance." : "",
    problems.length ? `Check in GHL: ${problems.join("; ")}.` : "",
  ].filter(Boolean);
  return { ok: notes.join(" ") };
}
