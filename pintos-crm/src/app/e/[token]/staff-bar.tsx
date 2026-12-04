import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";

/**
 * Shown only when someone signed in to the CRM opens a customer's estimate link (for example Nick
 * walking a homeowner through it on his tablet), so he can always get back. Customers never see it.
 */
export function StaffBar({ contactId, customerName, estimateId, estimateNumber }: { contactId: string; customerName: string; estimateId: string; estimateNumber: number }) {
  return (
    <div className="no-print sticky top-0 z-30 -mx-4 mb-4 bg-navy/95 px-4 py-2 backdrop-blur-sm sm:mx-0 sm:rounded-xl" data-testid="staff-bar">
      <div className="mx-auto flex max-w-[1040px] flex-wrap items-center gap-2">
        <Link
          href={`/customers/${contactId}`}
          className="flex min-h-10 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-[13px] font-extrabold text-white hover:bg-white/15"
        >
          <ArrowLeft size={15} aria-hidden /> Back to {customerName}
        </Link>
        <Link
          href={`/estimates/${estimateId}`}
          className="flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-[13px] font-extrabold text-[#C3D0DE] hover:bg-white/10 hover:text-white"
        >
          <FileText size={15} aria-hidden /> Estimate #{estimateNumber}
        </Link>
        <span className="ml-auto text-[11.5px] font-bold text-[#8FA3BA]">Team view · the customer doesn&apos;t see this bar</span>
      </div>
    </div>
  );
}
