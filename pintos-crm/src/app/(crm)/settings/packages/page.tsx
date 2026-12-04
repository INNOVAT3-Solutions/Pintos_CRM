import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getPlanSettings, listServices, termsFrom } from "@/lib/estimates/settings";
import { getPackages, getPackagesLabel } from "@/lib/packages/settings";
import { PageHeader } from "@/components/ui";
import { PackagesEditor } from "./packages-editor";

export async function generateMetadata() {
  return { title: await getPackagesLabel() };
}

export default async function PackagesPage() {
  const me = await requireUser();
  const [packages, label, services, plan] = await Promise.all([getPackages(), getPackagesLabel(), listServices({ activeOnly: true }), getPlanSettings()]);
  return (
    <div className="mx-auto max-w-[1040px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader
          title={label}
          subtitle="One-time bundles (e.g. Silver, Gold, Platinum): a set of services done together at a discount. Not recurring — the maintenance plan is the recurring part. Tap ? next to any setting for an explanation."
        />
      </div>
      <PackagesEditor
        initial={packages}
        initialLabel={label}
        terms={termsFrom(plan)}
        planName={plan.planName}
        services={services.map((s) => ({ id: s.id, name: s.name, unit: s.unit, price: s.price, minPrice: s.minPrice, planEligible: s.planEligible }))}
        canEdit={me.role === "admin"}
      />
    </div>
  );
}
