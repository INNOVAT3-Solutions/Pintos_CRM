import Link from "next/link";
import { notFound } from "next/navigation";
import { count, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { getDb, schema } from "@/lib/db";
import { getPlanSettings, listServices, termsFrom } from "@/lib/estimates/settings";
import { getPackages, getPackagesLabel } from "@/lib/packages/settings";
import { fmtDateTime } from "@/lib/format";
import { syncPayment } from "@/lib/payments/server";
import { PageHeader } from "@/components/ui";
import { EstimateBuilder } from "../builder";
import { ReopenButton } from "./reopen-button";
import { loadPrefill, toBuilder } from "../load";

export const metadata = { title: "Estimate" };

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [found] = await db.select().from(schema.estimates).where(eq(schema.estimates.id, id));
  if (!found) notFound();
  // Paid online since last time? Ask GHL (quietly; the page still loads if GHL is down).
  const paidNow = found.ghlInvoiceId && !found.paidAt ? await syncPayment(found).catch(() => false) : false;
  const est = paidNow ? (await db.select().from(schema.estimates).where(eq(schema.estimates.id, id)))[0]! : found;

  const [services, settings, initial, prefill, packages, packagesLabel] = await Promise.all([
    listServices(),
    getPlanSettings(),
    toBuilder(est),
    loadPrefill(est.contactId),
    getPackages({ activeOnly: true }),
    getPackagesLabel(),
  ]);

  const timeline = [
    `Created ${fmtDateTime(est.createdAt)} by ${est.createdByName}`,
    est.sentAt && `sent ${fmtDateTime(est.sentAt)}`,
    est.viewedAt && `opened by customer ${fmtDateTime(est.viewedAt)}`,
    est.decidedAt && `${est.status} ${fmtDateTime(est.decidedAt)}`,
    est.paidAt && `paid online ${fmtDateTime(est.paidAt)}${est.payMode === "test" ? " (test mode)" : ""}`,
  ].filter(Boolean);
  const awaitingPay = est.status === "accepted" && !est.paidAt && est.payUrl;
  // Admins can undo a customer's answer (e.g. accepted by mistake) while nothing was paid.
  const canReopen = me.role === "admin" && (est.status === "accepted" || est.status === "declined") && !est.paidAt;
  const jobCount = canReopen ? (await db.select({ n: count() }).from(schema.jobs).where(eq(schema.jobs.estimateId, est.id)))[0].n : 0;

  return (
    <div className="mx-auto max-w-[1340px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/estimates" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Estimates
      </Link>
      <div className="mt-2.5">
        <PageHeader title={`Estimate #${est.number}`} subtitle={timeline.join(" · ")} />
        {awaitingPay && (
          <p className="mt-1 text-[12.5px] font-bold text-warn" data-testid="awaiting-payment">
            Not paid yet{est.payMode === "test" ? " (test mode)" : ""}.{" "}
            <a href={est.payUrl!} target="_blank" rel="noreferrer" className="text-blue underline hover:text-brand">
              Open the pay page
            </a>{" "}
            to copy the link and send it to the customer.
          </p>
        )}
        {me.role === "admin" && <ReopenButton id={est.id} number={est.number} status={est.status} jobCount={jobCount} show={canReopen} />}
      </div>
      <EstimateBuilder
        mapsKey={env().GOOGLE_MAPS_API_KEY}
        canEditPrices={me.role === "admin"}
        initial={initial}
        services={services}
        // Once sent, the estimate keeps the membership terms it was sent with.
        terms={est.status === "draft" ? termsFrom(settings) : { ...est.terms, package: null }}
        packages={packages}
        packagesLabel={packagesLabel}
        planName={settings.planName}
        initialPrefill={prefill}
      />
    </div>
  );
}
