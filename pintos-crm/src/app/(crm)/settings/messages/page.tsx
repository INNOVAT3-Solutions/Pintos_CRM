import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getMessageSettings } from "@/lib/messages/settings";
import { PageHeader } from "@/components/ui";
import { MessageSettingsForm } from "./message-settings-form";

export const metadata = { title: "Automatic texts" };

export default async function MessageSettingsPage() {
  const me = await requireUser();
  const settings = await getMessageSettings();
  return (
    <div className="mx-auto max-w-[760px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader title="Automatic texts" subtitle="Crew alerts, appointment confirmations and follow-ups the CRM sends through GHL. Follow-ups can be cancelled from the job before they go out." />
      </div>
      <MessageSettingsForm initial={settings} canEdit={me.role === "admin"} />
    </div>
  );
}
