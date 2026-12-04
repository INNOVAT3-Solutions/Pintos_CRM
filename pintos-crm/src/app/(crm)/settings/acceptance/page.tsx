import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getAcceptanceSettings } from "@/lib/estimates/acceptance";
import { PageHeader } from "@/components/ui";
import { AcceptanceForm } from "./acceptance-form";
import { PaymentsCard } from "./payments-card";
import { getPaymentMode } from "@/lib/payments/settings";

export const metadata = { title: "Terms & payment" };

export default async function AcceptanceSettingsPage() {
  const me = await requireUser();
  const [settings, payMode] = await Promise.all([getAcceptanceSettings(), getPaymentMode()]);
  return (
    <div className="mx-auto max-w-[760px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader
          title="Terms & payment"
          subtitle="When a customer accepts an estimate online they read these terms, tick “I agree”, sign with their finger, and then pay with the link below."
        />
      </div>
      <div className="mb-4">
        <PaymentsCard initial={payMode} canEdit={me.role === "admin"} />
      </div>
      <AcceptanceForm initial={settings} canEdit={me.role === "admin"} />
    </div>
  );
}
