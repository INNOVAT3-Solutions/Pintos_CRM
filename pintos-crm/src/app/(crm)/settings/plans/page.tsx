import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPlanSettings, listServices } from "@/lib/estimates/settings";
import { getPackagesLabel } from "@/lib/packages/settings";
import { PageHeader } from "@/components/ui";
import { PlanSettingsForm } from "./plan-settings-form";

export const metadata = { title: "Maintenance plans" };

export default async function PlanSettingsPage() {
  const me = await requireUser();
  const [settings, services, packagesLabel] = await Promise.all([getPlanSettings(), listServices({ activeOnly: true }), getPackagesLabel()]);
  return (
    <div className="mx-auto max-w-[1040px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader
          title="Maintenance plans"
          subtitle="The recurring membership: we come back on a schedule at a lower price per visit. Tap ? next to any setting for an explanation. Changes apply to new estimates; ones already sent keep their terms."
        />
      </div>
      <PlanSettingsForm
        initial={settings}
        canEdit={me.role === "admin"}
        packagesLabel={packagesLabel}
        services={services.map((s) => ({ id: s.id, name: s.name, unit: s.unit, price: s.price, minPrice: s.minPrice, planEligible: s.planEligible }))}
      />
    </div>
  );
}
