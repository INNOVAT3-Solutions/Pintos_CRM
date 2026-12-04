import "server-only";
import { ghl, locationId } from "./client";
import { business, contactDetails, item, ymd, type ContactRef, type GhlLineItem } from "./estimates";

/**
 * GHL invoices paid online. GHL's pay page charges the card through the Stripe
 * account connected in GHL → Payments. Verified in Stripe test mode on 2026-12-04:
 * text2pay (draft) returns the pay link, "send_manually" opens it for payment
 * without GHL texting or emailing anyone, and GET shows status "paid" once paid.
 */

export type InvoiceStatus = "draft" | "sent" | "payment_processing" | "paid" | "void" | "partially_paid";

let issuerCache: string | null = null;

/** The GHL user invoices are issued by (GHL requires one): the sub-account's first admin. */
async function issuerId(): Promise<string> {
  if (issuerCache) return issuerCache;
  const d = await ghl<{ users?: { id: string; deleted?: boolean; roles?: { role?: string } }[] }>("/users/", { query: { locationId: locationId() } });
  const users = (d.users ?? []).filter((u) => !u.deleted);
  const u = users.find((x) => x.roles?.role === "admin") ?? users[0];
  if (!u) throw new Error("no GHL user to issue the invoice");
  issuerCache = u.id;
  return u.id;
}

/** Create an invoice and open it for payment, without GHL sending anything. Returns its pay link. */
export async function createPayInvoice(input: {
  contact: ContactRef;
  name: string;
  items: GhlLineItem[];
  discountPct: number;
  notesHtml: string;
  liveMode: boolean;
}): Promise<{ id: string; url: string; total: number }> {
  const A = { altId: locationId(), altType: "location" as const };
  const today = ymd(new Date());
  const userId = await issuerId();
  const sendTo = {
    email: input.contact.email ? [input.contact.email] : [],
    phoneNo: input.contact.phone ? [input.contact.phone] : [],
  };
  const t = await ghl<{ invoice: { _id: string; total: number }; invoiceUrl: string }>("/invoices/text2pay", {
    method: "POST",
    body: {
      ...A,
      name: input.name.slice(0, 40),
      title: "INVOICE",
      currency: "USD",
      businessDetails: await business(),
      items: input.items.map(item),
      discount: input.discountPct > 0 ? { type: "percentage", value: input.discountPct } : { type: "fixed", value: 0 },
      contactDetails: contactDetails(input.contact),
      issueDate: today,
      dueDate: today,
      sentTo: sendTo,
      termsNotes: input.notesHtml,
      liveMode: input.liveMode,
      action: "draft",
      userId,
    },
  });
  // A draft can't be paid. "send_manually" opens it without texting or emailing the customer.
  await ghl(`/invoices/${t.invoice._id}/send`, { method: "POST", body: { ...A, userId, action: "send_manually", liveMode: input.liveMode } });
  return { id: t.invoice._id, url: t.invoiceUrl, total: t.invoice.total };
}

export async function invoiceStatus(id: string): Promise<{ status: InvoiceStatus; amountPaid: number; amountDue: number }> {
  const d = await ghl<{ status: InvoiceStatus; amountPaid?: number; amountDue?: number }>(`/invoices/${id}`, {
    query: { altId: locationId(), altType: "location" },
  });
  return { status: d.status, amountPaid: d.amountPaid ?? 0, amountDue: d.amountDue ?? 0 };
}

/**
 * Start a recurring plan schedule (created as a draft when the estimate was accepted).
 * GHL then sends the customer an invoice with a pay link before each bill.
 */
export async function startSchedule(id: string, liveMode: boolean) {
  await ghl(`/invoices/schedule/${id}/schedule`, { method: "POST", body: { altId: locationId(), altType: "location", liveMode } });
}

/* ---------------- Undo (Reopen an accepted estimate) ----------------
 * Shapes from GHL's own API spec (GoHighLevel/highlevel-api-docs, apps/invoices.json):
 * void-invoice and delete-estimate take altId/altType in the JSON body;
 * delete-invoice-schedule takes them in the query string.
 */

/** Void an unpaid invoice so its pay link stops working. */
export async function voidInvoice(id: string) {
  await ghl(`/invoices/${id}/void`, { method: "POST", body: { altId: locationId(), altType: "location" } });
}

/** Delete an estimate from GHL (the one made when the customer accepted). */
export async function deleteGhlEstimate(id: string) {
  await ghl(`/invoices/estimate/${id}`, { method: "DELETE", body: { altId: locationId(), altType: "location" } });
}

/** Delete a recurring plan schedule (made as a draft when the customer joined the plan). */
export async function deleteSchedule(id: string) {
  await ghl(`/invoices/schedule/${id}`, { method: "DELETE", query: { altId: locationId(), altType: "location" } });
}
