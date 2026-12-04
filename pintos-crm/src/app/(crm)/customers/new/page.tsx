import Link from "next/link";
import { getPipelines } from "@/lib/crm/queries";
import { env } from "@/lib/env";
import { Card, PageHeader } from "@/components/ui";
import { NewCustomerForm } from "./new-customer-form";

export const metadata = { title: "New job" };

/** Step 1 of the new-job flow: start the profile → measure the property → draft the estimate. */
export default async function NewCustomerPage() {
  const [pipeline] = await getPipelines();
  return (
    <div className="mx-auto max-w-[760px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/customers" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Customers
      </Link>
      <div className="mt-2.5">
        <PageHeader title="New job" subtitle="Step 1 of 3: start the customer's profile. Next you'll measure the property, then draft the estimate." />
      </div>
      <Card>
        <NewCustomerForm firstStage={pipeline ? `${pipeline.name} → ${pipeline.stages[0]?.name}` : null} mapsKey={env().GOOGLE_MAPS_API_KEY} />
      </Card>
    </div>
  );
}
