import "server-only";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Estimate } from "@/lib/db/schema";
import { createPayInvoice, invoiceStatus, startSchedule } from "@/lib/ghl/invoices";
import { todayItems } from "@/lib/estimates/server";
import { getPaymentMode } from "./settings";

/**
 * Paying for today's job online. When an estimate is accepted, a GHL invoice is made for
 * today's total and the customer is sent to GHL's pay page (Stripe). The CRM learns it's paid
 * by asking GHL (on page loads and when GHL's webhook pings), then starts the plan's
 * recurring bills, which GHL sends with a pay link before each one.
 */

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ESC[c] ?? c);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The pay link for an accepted estimate's job, making the GHL invoice the first time.
 * Null when online payment is off, there's nothing to pay, or it's already paid.
 * Throws if GHL refuses (callers fall back to the manual payment link).
 */
export async function payTodayLink(estimateId: string): Promise<string | null> {
  const mode = await getPaymentMode();
  if (mode === "off") return null;
  const db = await getDb();
  const [est] = await db.select().from(schema.estimates).where(eq(schema.estimates.id, estimateId));
  if (!est || est.status !== "accepted" || !est.choice || est.paidAt || est.choice.todayTotal <= 0) return null;

  // Reuse the invoice already made (same mode), unless GHL says it's paid or was voided.
  if (est.ghlInvoiceId && est.payUrl && est.payMode === mode) {
    const s = await invoiceStatus(est.ghlInvoiceId);
    if (s.status === "paid") {
      await markPaid(est);
      return null;
    }
    if (s.status !== "void") return est.payUrl;
  }

  const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId));
  if (!c) throw new Error("customer not found");
  const { items, discountPct } = todayItems(est, est.choice);
  const inv = await createPayInvoice({
    contact: { id: c.id, name: c.name, email: c.email, phone: c.phone },
    name: `Estimate #${est.number}`,
    items,
    discountPct,
    notesHtml: `<p>Today's service from estimate #${est.number}, accepted online by ${esc(est.choice.signedName)}.</p>`,
    liveMode: mode === "live",
  });
  if (Math.abs(inv.total - est.choice.todayTotal) > 0.02) {
    await db
      .update(schema.estimates)
      .set({ ghlError: [est.ghlError, `GHL invoice total ${money(inv.total)} differs from the CRM total ${money(est.choice.todayTotal)}`].filter(Boolean).join("; ") })
      .where(eq(schema.estimates.id, est.id));
  }
  // If two requests raced, keep the invoice saved first.
  const [saved] = await db
    .update(schema.estimates)
    .set({ ghlInvoiceId: inv.id, payUrl: inv.url, payMode: mode, updatedAt: new Date() })
    .where(
      and(
        eq(schema.estimates.id, est.id),
        est.ghlInvoiceId ? eq(schema.estimates.ghlInvoiceId, est.ghlInvoiceId) : isNull(schema.estimates.ghlInvoiceId),
      ),
    )
    .returning();
  if (!saved) {
    const [now] = await db.select().from(schema.estimates).where(eq(schema.estimates.id, est.id));
    return now?.payUrl ?? inv.url;
  }
  await db.insert(schema.activity).values({
    staffName: "CRM",
    action: "estimate.invoice",
    contactId: est.contactId,
    summary: `Invoice for estimate #${est.number} ready to pay online${mode === "test" ? " (Stripe TEST mode)" : ""}: ${money(inv.total)}`,
  });
  return inv.url;
}

/** Ask GHL whether the estimate's invoice is paid; record it the first time. Returns true when paid. */
export async function syncPayment(est: Estimate): Promise<boolean> {
  if (est.paidAt) return true;
  if (!est.ghlInvoiceId) return false;
  const s = await invoiceStatus(est.ghlInvoiceId);
  if (s.status !== "paid") return false;
  await markPaid(est);
  return true;
}

/** Check every accepted, unpaid estimate of a customer (used by the GHL webhook). */
export async function syncContactPayments(contactId: string): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.estimates)
    .where(and(eq(schema.estimates.contactId, contactId), isNotNull(schema.estimates.ghlInvoiceId), isNull(schema.estimates.paidAt)));
  let n = 0;
  for (const r of rows) if (await syncPayment(r).catch(() => false)) n++;
  return n;
}

async function markPaid(est: Estimate) {
  const db = await getDb();
  const [row] = await db
    .update(schema.estimates)
    .set({ paidAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.estimates.id, est.id), isNull(schema.estimates.paidAt)))
    .returning();
  if (!row) return; // already recorded
  const test = row.payMode === "test";
  await db.insert(schema.activity).values({
    staffName: "CRM",
    action: "estimate.paid",
    contactId: row.contactId,
    summary: `Paid online for estimate #${row.number}: ${money(row.choice?.todayTotal ?? 0)}${test ? " (Stripe TEST mode, no real money)" : ""}`,
  });
  // They joined the membership: start its recurring bills, which GHL sends with a pay link before each one.
  // Skipped in test mode, because the schedule is a live one.
  if (row.choice?.joinedPlan && row.ghlScheduleId && !test) {
    try {
      await startSchedule(row.ghlScheduleId, true);
    } catch (e) {
      await db
        .update(schema.estimates)
        .set({
          ghlError: [row.ghlError, `plan bills not started in GHL (${errText(e)}); start them in GHL → Payments → Recurring invoices`]
            .filter(Boolean)
            .join("; "),
        })
        .where(eq(schema.estimates.id, row.id));
    }
  }
}

/**
 * For the customer's page and the accept step: whether today's job is paid, and where to pay if not.
 * Online invoice first; if payment is off or GHL fails, the manual link from Settings → Terms & payment.
 */
export async function paymentState(est: Pick<Estimate, "id" | "status" | "paidAt">, manualLink: string): Promise<{ paid: boolean; payUrl: string | null }> {
  if (est.status !== "accepted") return { paid: false, payUrl: null };
  if (est.paidAt) return { paid: true, payUrl: null };
  try {
    const url = await payTodayLink(est.id);
    if (url) return { paid: false, payUrl: url };
    const db = await getDb();
    const [now] = await db.select({ paidAt: schema.estimates.paidAt }).from(schema.estimates).where(eq(schema.estimates.id, est.id));
    if (now?.paidAt) return { paid: true, payUrl: null };
  } catch (e) {
    console.error("online payment link failed", errText(e));
  }
  return { paid: false, payUrl: manualLink || null };
}
