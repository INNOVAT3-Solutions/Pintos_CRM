"use server";

/**
 * Actions the HOMEOWNER triggers from their estimate page. No login: the
 * estimate's secret token is the only key, so every action re-loads the
 * estimate by token, only allows choices the business offered, and recomputes
 * every price on the server.
 */
import { and, eq, notInArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import type { EstimateChoice, PlanItem } from "@/lib/db/schema";
import { addNote } from "@/lib/ghl/api";
import { money } from "@/lib/format";
import { extraLines, requiredLines, totals, usableOffers } from "./pricing";
import { pushAcceptedToGhl } from "./server";
import { paymentState } from "@/lib/payments/server";
import { createJobsForAcceptedEstimate } from "@/lib/jobs/server";
import { appOrigin } from "@/lib/jobs/confirm";
import { textCrewAboutAcceptance } from "@/lib/messages/crew-alert";
import { saveDeclinedAsOptions, settleOptionsOnAccept } from "@/lib/options/server";
import { getAcceptanceSettings } from "./acceptance";

export interface PublicResult {
  ok?: boolean;
  error?: string;
  /** Where "Pay online" goes after accepting, when there is one. */
  payUrl?: string | null;
}

const token = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/);

const acceptSchema = z.object({
  token,
  joinedPlan: z.boolean(),
  /** Indexes into the estimate's offered plan items, each with the chosen frequency. */
  items: z
    .array(z.object({ index: z.number().int().min(0).max(50), frequency: z.enum(["monthly", "bimonthly", "quarterly", "semiannual", "annual"]) }))
    .max(20),
  signedName: z.string().trim().min(2, "Type your full name to accept").max(120),
  /** The package (one-time bundle) they picked, if any. */
  packageId: z.string().max(40).nullable().optional(),
  /** Finger signature (PNG data URL, a few KB). */
  signature: z
    .string()
    .max(400_000, "That signature is too large. Clear it and sign again.")
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Sign in the box to accept"),
  /** Ticked "I agree" to the terms & conditions (required when terms are set). */
  termsAccepted: z.boolean(),
  /** Indexes into the estimate's extras (optional add-ons) the customer ticked. */
  extraIdx: z.array(z.number().int().min(0).max(50)).max(40).optional(),
});

// Light abuse protection for a public endpoint.
const hits = new Map<string, { n: number; at: number }>();
function tooMany(key: string) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.at > 60_000) {
    hits.set(key, { n: 1, at: now });
    return false;
  }
  h.n++;
  return h.n > 10;
}

async function load(t: string) {
  const db = await getDb();
  const [est] = await db.select().from(schema.estimates).where(eq(schema.estimates.publicToken, t));
  return est ?? null;
}

export async function acceptEstimate(input: z.infer<typeof acceptSchema>): Promise<PublicResult> {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Something's missing." };
  const v = parsed.data;
  if (tooMany(v.token)) return { error: "Too many attempts. Please wait a minute." };

  const est = await load(v.token);
  if (!est || est.status === "draft") return { error: "This estimate isn't available." };
  const acceptance = await getAcceptanceSettings();
  if (est.status === "accepted") return { ok: true, payUrl: (await paymentState(est, acceptance.paymentLink)).payUrl }; // already done; idempotent
  if (est.status === "declined") return { error: "This estimate was declined. Contact us for a new one." };

  if (acceptance.termsText && !v.termsAccepted) return { error: "Please tick the box to agree to the terms & conditions." };

  // A package must be one that was offered on this estimate.
  const offer = v.packageId ? (usableOffers(est.packageOffers).find((o) => o.package.id === v.packageId) ?? null) : null;
  if (v.packageId && !offer) return { error: "Pick one of the packages shown, or just the services listed." };

  // Membership choices must come from what was offered, at frequencies the business allows.
  let chosen: PlanItem[] = [];
  if (v.joinedPlan) {
    if (!est.planOffered) return { error: "A plan wasn't offered on this estimate." };
    const seen = new Set<number>();
    for (const c of v.items) {
      const offered = est.planItems[c.index];
      if (!offered || seen.has(c.index)) return { error: "That plan choice isn't available." };
      if (!est.terms.frequencies.includes(c.frequency) && c.frequency !== offered.frequency) return { error: "That visit frequency isn't available." };
      seen.add(c.index);
      chosen.push({ ...offered, frequency: c.frequency });
    }
    if (!chosen.length) return { error: "Pick at least one service for your plan, or choose one-time." };
  } else {
    chosen = [];
  }

  // Extras: only ones offered on this estimate. Picked ones become normal lines; the rest are dropped from the job.
  const extras = extraLines(est.lines);
  const pickedIdx = new Set(v.extraIdx ?? []);
  if ([...pickedIdx].some((i) => !extras[i])) return { error: "That extra isn't available on this estimate." };
  const picked = extras.filter((_, i) => pickedIdx.has(i)).map((l) => ({ ...l, optional: undefined }));
  const skipped = extras.filter((_, i) => !pickedIdx.has(i));
  const baseLines = [...requiredLines(est.lines), ...picked];

  const t = totals(baseLines, chosen.length ? chosen : null, est.terms, offer ? { name: offer.package.name, discountPct: offer.package.discountPct, items: offer.items } : null);
  const packageName = offer?.package.name ?? null;
  const choice: EstimateChoice = {
    joinedPlan: !!t.plan,
    items: chosen.map((i) => ({ serviceId: i.serviceId, name: i.name, frequency: i.frequency })),
    signedName: v.signedName,
    todayTotal: t.today,
    discountPct: t.discountPct,
    planAnnual: t.plan?.annual ?? 0,
    billingMonths: t.plan?.billingMonths ?? 0,
    billingAmount: t.plan?.billingAmount ?? 0,
    packageName,
    ...(offer ? { lineDiscounts: t.pct } : {}),
    signature: v.signature,
    termsAcceptedAt: acceptance.termsText ? new Date().toISOString() : undefined,
    termsVersion: acceptance.termsText ? acceptance.termsUpdatedAt : null,
    linesBefore: est.lines,
  };

  const db = await getDb();
  // Record the acceptance first — it's the customer's decision, whatever happens with GHL.
  const [row] = await db
    .update(schema.estimates)
    .set({
      status: "accepted",
      choice,
      decidedAt: new Date(),
      updatedAt: new Date(),
      // Today's job exactly as bought (picked extras in, skipped ones out; a package adds its services),
      // so GHL, the invoice, jobs and the PDF all see the same work.
      lines: t.lines,
    })
    // Only if still undecided: a double tap or a second tab can't accept twice (twice the jobs, GHL pushes and crew texts).
    .where(and(eq(schema.estimates.id, est.id), notInArray(schema.estimates.status, ["accepted", "declined", "draft"])))
    .returning();
  if (!row) {
    const now = await load(v.token);
    if (now?.status === "accepted") return { ok: true, payUrl: (await paymentState(now, acceptance.paymentLink)).payUrl };
    return { error: "This estimate was already answered. Contact us if that's not right." };
  }
  await db.insert(schema.activity).values({
    staffName: `${v.signedName} (customer)`,
    action: "estimate.accept",
    contactId: est.contactId,
    summary: `Accepted estimate #${est.number}: ${money(t.today)} today${picked.length ? ` (added ${picked.map((l) => l.name).join(", ")})` : ""}${packageName ? ` with the ${packageName} package` : ""}${t.plan ? `, joined the membership at ${money(t.plan.billingAmount)} every ${t.plan.billingMonths} months` : ""}`,
  });

  await pushAcceptedToGhl(row, choice);
  await settleOptionsOnAccept(est, t.lines, skipped);
  // The work they bought becomes a job to schedule (+ the first plan visit if they joined).
  const jobs = await createJobsForAcceptedEstimate(row, choice);
  // Text the crew (Settings → Automatic texts) once the customer has their confirmation; GHL never slows them down.
  const origin = await appOrigin();
  after(() => textCrewAboutAcceptance(row, jobs.find((j) => j.kind === "service") ?? jobs[0] ?? null, origin).catch(() => {}));
  revalidatePath("/jobs");
  revalidatePath(`/estimates/${est.id}`);
  revalidatePath(`/customers/${est.contactId}`);
  // Payment: a GHL invoice paid by card through GHL's Stripe (Settings → Terms & payment → Online card payments),
  // or the manual payment link when that's off or GHL fails.
  return { ok: true, payUrl: (await paymentState(row, acceptance.paymentLink)).payUrl };
}

const declineSchema = z.object({ token, reason: z.string().trim().max(1000) });

export async function declineEstimate(input: z.infer<typeof declineSchema>): Promise<PublicResult> {
  const parsed = declineSchema.safeParse(input);
  if (!parsed.success) return { error: "Something went wrong." };
  if (tooMany(parsed.data.token)) return { error: "Too many attempts. Please wait a minute." };
  const est = await load(parsed.data.token);
  if (!est || est.status === "draft") return { error: "This estimate isn't available." };
  if (est.status === "accepted" || est.status === "declined") return { error: `This estimate was already ${est.status}.` };

  const db = await getDb();
  const [row] = await db
    .update(schema.estimates)
    .set({ status: "declined", decidedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.estimates.id, est.id), notInArray(schema.estimates.status, ["accepted", "declined", "draft"])))
    .returning({ id: schema.estimates.id });
  if (!row) return { error: "This estimate was already answered." };
  await db.insert(schema.activity).values({
    staffName: "Customer",
    action: "estimate.decline",
    contactId: est.contactId,
    summary: `Declined estimate #${est.number}${parsed.data.reason ? `: “${parsed.data.reason}”` : ""}`,
  });
  // Keep what was quoted on the house profile, so it can be offered again later.
  await saveDeclinedAsOptions(est);
  try {
    await addNote(est.contactId, `Estimate #${est.number} declined by the customer online.${parsed.data.reason ? `\nReason: ${parsed.data.reason}` : ""}`);
  } catch {
    /* the decline is recorded in the CRM even if GHL is unreachable */
  }
  revalidatePath(`/estimates/${est.id}`);
  return { ok: true };
}
