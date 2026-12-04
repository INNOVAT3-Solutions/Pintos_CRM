"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, Clock, Navigation } from "lucide-react";
import { markJobConfirmed, requestJobConfirmation, sendJobOnMyWay, type JobResult } from "@/lib/jobs/actions";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";
import { MessagePreview } from "@/components/message-preview";

export interface ConfirmationView {
  jobId: string;
  status: "scheduled" | "in_progress";
  requestedAt: string | null; // display text
  confirmedAt: string | null; // display text
  confirmedVia: "link" | "sms" | "staff" | null;
  firstName: string;
  phone: string | null;
  blocked: string | null;
  tech: { name: string; photoPath: string | null };
  photoWillSend: boolean;
  texts: { request: string; confirmed: string; onMyWay: string };
}

const VIA = { link: "tapped Confirm on their link", sms: "replied YES", staff: "marked confirmed by staff" } as const;

/** Appointment confirmation status for a scheduled job, plus "On my way". */
export function ConfirmationCard({ v }: { v: ConfirmationView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<JobResult | null>(null);
  const [preview, setPreview] = useState<"request" | "onMyWay" | null>(null);
  const run = (fn: () => Promise<JobResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      setPreview(null);
      router.refresh();
    });

  return (
    <Card>
      <SectionLabel>Appointment confirmation</SectionLabel>
      {v.confirmedAt ? (
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-good-tint px-3 py-2.5 text-good">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden />
          <div>
            <div className="text-[14px] font-extrabold">Confirmed</div>
            <div className="text-[12.5px] font-semibold">
              {v.firstName} {v.confirmedVia ? VIA[v.confirmedVia] : "confirmed"} · {v.confirmedAt}
            </div>
          </div>
        </div>
      ) : v.requestedAt ? (
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-warn-tint px-3 py-2.5 text-warn">
          <Clock size={18} className="mt-0.5 shrink-0" aria-hidden />
          <div>
            <div className="text-[14px] font-extrabold">Waiting for {v.firstName}</div>
            <div className="text-[12.5px] font-semibold">Confirm link texted {v.requestedAt}. They can tap it or reply YES.</div>
          </div>
        </div>
      ) : (
        <p className="mt-1 text-[12.5px] font-semibold text-muted">{v.firstName} hasn&apos;t been asked to confirm this appointment.</p>
      )}

      {v.blocked ? (
        <p className="mt-2 text-[12.5px] font-semibold text-warn">{v.blocked}</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!v.confirmedAt && (
            <Button variant={v.requestedAt ? "secondary" : "primary"} disabled={pending} onClick={() => setPreview(preview === "request" ? null : "request")}>
              {v.requestedAt ? "Resend confirm link" : "Text a confirm link"}
            </Button>
          )}
          <Button variant="secondary" disabled={pending} onClick={() => setPreview(preview === "onMyWay" ? null : "onMyWay")}>
            <Navigation size={15} aria-hidden /> On my way
          </Button>
          {!v.confirmedAt && (
            <Button variant="ghost" disabled={pending} onClick={() => run(() => markJobConfirmed(v.jobId))}>
              Mark confirmed
            </Button>
          )}
        </div>
      )}

      {preview && (
        <div className="mt-3 rounded-xl border border-brand/40 bg-brand-tint p-3">
          <MessagePreview channel="sms" to={`${v.firstName} · ${v.phone}`} text={preview === "request" ? v.texts.request : v.texts.onMyWay} />
          {preview === "onMyWay" && (
            <p className="mt-2 text-[12px] font-semibold text-ink-2">
              {v.photoWillSend
                ? `${v.tech.name}'s photo goes with it.`
                : v.tech.photoPath
                  ? "The photo is only attached from the live site (GHL has to download it from a public address)."
                  : `No photo of ${v.tech.name} yet. Add one on the Team page and it will go with this text.`}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-[12.5px] font-extrabold text-brand-deep">Send this text to {v.phone}?</span>
            <Button variant="ghost" disabled={pending} onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() => run(() => (preview === "request" ? requestJobConfirmation(v.jobId) : sendJobOnMyWay(v.jobId)))}
            >
              {pending ? "Sending…" : "Send now"}
            </Button>
          </div>
        </div>
      )}

      {result?.error && <div className="mt-2"><Notice tone="error">{result.error}</Notice></div>}
      {result?.ok && <div className="mt-2"><Notice tone="ok">{result.ok}</Notice></div>}
      {!v.confirmedAt && (
        <p className="mt-3 text-[11.5px] font-semibold text-faint">
          When {v.firstName} confirms, they get: “{v.texts.confirmed}”{v.photoWillSend ? ` with ${v.tech.name}'s photo.` : ""}
        </p>
      )}
    </Card>
  );
}
