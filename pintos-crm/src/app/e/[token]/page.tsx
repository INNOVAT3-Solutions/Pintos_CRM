import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { customerViewProps } from "@/lib/estimates/customer-view";
import { CustomerPageShell } from "@/components/customer-page-shell";
import { CustomerEstimate } from "./customer-estimate";
import { StaffBar } from "./staff-bar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your estimate · Pinto's Pressure Washing", robots: { index: false, follow: false } };

export default async function PublicEstimatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const [est] = /^[A-Za-z0-9_-]{20,64}$/.test(token)
    ? await db.select().from(schema.estimates).where(eq(schema.estimates.publicToken, token))
    : [];

  const shell = (children: React.ReactNode) => <CustomerPageShell>{children}</CustomerPageShell>;

  if (!est || est.status === "draft") {
    return shell(
      <div className="rounded-2xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
        <h1 className="font-display text-[22px] font-extrabold">This estimate isn&apos;t available</h1>
        <p className="mt-1 text-[13.5px] font-semibold text-muted">The link may be incomplete, or the estimate was withdrawn.</p>
      </div>,
    );
  }

  // Someone signed in to the CRM (e.g. Nick showing it on his tablet): give them a way back, and
  // don't count their visit as the customer opening the link.
  const staff = await getCurrentUser();
  const [contact] = staff
    ? await db.select({ name: schema.ghlContacts.name }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, est.contactId))
    : [];

  // First open by the customer.
  if (est.status === "sent" && !staff) {
    await db.update(schema.estimates).set({ status: "viewed", viewedAt: new Date() }).where(eq(schema.estimates.id, est.id));
  }

  return (
    <CustomerPageShell footer={false}>
      {staff && <StaffBar contactId={est.contactId} customerName={contact?.name || "customer"} estimateId={est.id} estimateNumber={est.number} />}
      <CustomerEstimate {...(await customerViewProps({ ...est, status: est.status === "sent" && !staff ? "viewed" : est.status }))} />
    </CustomerPageShell>
  );
}
