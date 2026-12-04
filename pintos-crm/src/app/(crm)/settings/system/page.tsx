import Link from "next/link";
import { CheckCircle2, CircleAlert, KeyRound } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getGhlStatus, type CapabilityCheck } from "@/lib/ghl/status";
import { Card, PageHeader, Pill, SectionLabel } from "@/components/ui";
import { RecheckButton } from "../recheck-button";

export const metadata = { title: "System & connections" };

const STATE_PILL: Record<CapabilityCheck["state"], { tone: "good" | "warn" | "bad"; text: string }> = {
  ok: { tone: "good", text: "Connected" },
  missing_scope: { tone: "warn", text: "Needs permission" },
  needs_setup: { tone: "warn", text: "Needs setup in GHL" },
  error: { tone: "bad", text: "Error" },
};

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/** Technical page for the administrator / tech support: the GoHighLevel connection, area by area. */
export default async function SystemPage() {
  await requireAdmin();
  const status = await getGhlStatus();
  const missing = status.checks.filter((c) => c.state === "missing_scope");

  return (
    <div className="mx-auto max-w-[1040px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/settings" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Settings
      </Link>
      <div className="mt-2.5">
        <PageHeader
          title="System & connections"
          subtitle="For the administrator and tech support. The CRM's link to GoHighLevel, where customers, deals, calendars and payments live."
        />
      </div>

      <Card className="mb-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionLabel>GoHighLevel account</SectionLabel>
            {status.connected && status.account ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <CheckCircle2 size={18} className="text-good" aria-hidden />
                <span className="text-[17px] font-extrabold text-ink">{status.account.name}</span>
                <span className="text-[13px] font-semibold text-muted">
                  {[status.account.city, status.account.state].filter(Boolean).join(", ")} · {status.account.timezone}
                </span>
              </div>
            ) : (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-bad">
                <CircleAlert size={18} aria-hidden />
                <span className="text-[15px] font-extrabold">Not connected</span>
                <span className="text-[13px] font-semibold">{status.error}</span>
              </div>
            )}
          </div>
          <RecheckButton />
        </div>

        {missing.length > 0 && (
          <div className="mb-4 rounded-xl border border-warn/30 bg-warn-tint p-3.5 text-[13px] font-semibold text-ink">
            <div className="mb-1 flex items-center gap-2 font-extrabold text-warn">
              <KeyRound size={15} aria-hidden /> {missing.length} permission{missing.length > 1 ? "s" : ""} missing on the GHL token
            </div>
            In GHL go to <b>Settings → Private Integrations → Pintos CRM → Edit</b>, tick the scopes listed below, save, then press <b>Recheck</b>. The token
            itself doesn&apos;t change.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="stack-table w-full min-w-[620px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-line-soft text-[11px] font-extrabold tracking-[0.8px] text-muted uppercase">
                <th className="py-2 pr-3">Area</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">In GHL now</th>
                <th className="py-2">Used for</th>
              </tr>
            </thead>
            <tbody>
              {status.checks.map((c) => (
                <tr key={c.key} className="border-b border-line-soft align-top last:border-0">
                  <td data-label="" className="py-2.5 pr-3 font-extrabold text-ink">{c.label}</td>
                  <td data-label="Status" className="py-2.5 pr-3">
                    <Pill tone={STATE_PILL[c.state].tone}>{STATE_PILL[c.state].text}</Pill>
                  </td>
                  <td data-label="In GHL now" className="py-2.5 pr-3 font-semibold text-ink-2">
                    {c.state === "ok" ? (
                      c.detail
                    ) : c.state === "needs_setup" ? (
                      <span className="text-warn">{c.detail}</span>
                    ) : c.state === "missing_scope" ? (
                      <span>
                        Tick: <code className="rounded bg-hover px-1 text-[12px]">{c.scopes}</code>
                      </span>
                    ) : (
                      <span className="text-bad">{c.detail}</span>
                    )}
                  </td>
                  <td data-label="Used for" className="py-2.5 font-semibold text-muted">{c.usedFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 text-[11.5px] font-semibold text-faint">
          Checked {dateFmt.format(new Date(status.checkedAt))} ET. The token stays on the server and is never sent to the browser.
        </div>
      </Card>
    </div>
  );
}
