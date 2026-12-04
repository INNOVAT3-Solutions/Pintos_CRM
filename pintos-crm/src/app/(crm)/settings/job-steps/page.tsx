import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getJobProtocol } from "@/lib/jobs/protocol";
import { PageHeader } from "@/components/ui";
import { JobStepsForm } from "./job-steps-form";

export const metadata = { title: "Job steps" };

export default async function JobStepsPage() {
  const me = await requireUser();
  const protocol = await getJobProtocol();
  return (
    <div className="mx-auto max-w-[760px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader
          title="Job steps"
          subtitle="What the crew does on every job. When they tap Start job, the CRM walks them through: before photos, these steps and the job's services, after photos, then finish."
        />
      </div>
      <JobStepsForm initial={protocol.steps} canEdit={me.role === "admin"} />
    </div>
  );
}
