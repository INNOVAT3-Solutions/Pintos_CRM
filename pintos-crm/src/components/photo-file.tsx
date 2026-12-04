"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Camera, X } from "lucide-react";
import { AREA_LABEL, photoUrl } from "@/lib/photos/areas";
import { deletePhoto } from "@/lib/photos/actions";
import type { PhotoFileGroup } from "@/lib/photos/server";
import { fmtDate } from "@/lib/format";
import { Card, Notice, Pill } from "@/components/ui";

const TONE: Record<string, "good" | "bad" | "warn" | "neutral"> = { accepted: "good", declined: "bad", draft: "neutral", sent: "warn", viewed: "warn" };

/** The house's photos, grouped by the estimate they went out with, kept as a record of each visit. */
export function PhotoFile({ contactId, groups }: { contactId: string; groups: PhotoFileGroup[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const count = new Set(groups.flatMap((g) => g.photos.map((p) => p.id))).size;

  return (
    <Card>
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-extrabold">
          <Camera size={16} className="text-brand" aria-hidden /> Files
          {count > 0 && <span className="text-[12px] font-bold text-muted">{count} photo{count === 1 ? "" : "s"}</span>}
        </div>
        <Link href={`/estimates/new?contact=${contactId}`} className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand">
          + Estimate with new photos
        </Link>
      </div>
      <p className="mb-3 text-[12px] font-semibold text-muted">
        Photos from each visit, filed with the estimate they were sent with. Photos a customer has seen are kept for good.
      </p>
      {groups.length === 0 && <p className="text-[12.5px] font-semibold text-faint">No photos yet. Add them on an estimate.</p>}
      <div className="space-y-4" data-testid="photo-file">
        {groups.map((g) => (
          <div key={g.key}>
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[12.5px] font-extrabold text-ink">
              {g.estimate ? (
                <>
                  <Link href={`/estimates/${g.estimate.id}`} className="text-blue hover:text-brand">
                    Estimate #{g.estimate.number}
                  </Link>
                  <span className="font-bold text-muted">{fmtDate(new Date(g.estimate.date))}</span>
                  <Pill tone={TONE[g.estimate.status] ?? "neutral"}>{g.estimate.status === "viewed" ? "opened" : g.estimate.status}</Pill>
                </>
              ) : (
                <span>Not on an estimate</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {g.photos.map((p) => (
                <div key={p.id} className={`relative w-[88px] ${p.onEstimate || !g.estimate ? "" : "opacity-55"}`}>
                  <a href={photoUrl(p.id)} target="_blank" rel="noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photoUrl(p.id, "thumb")} alt={`${AREA_LABEL[p.area]} photo`} loading="lazy" className="size-[88px] rounded-lg border border-line-soft object-cover" />
                  </a>
                  <span className="mt-0.5 block text-[11px] font-extrabold text-ink">{AREA_LABEL[p.area]}</span>
                  <span className="block text-[10.5px] font-semibold text-muted">
                    {g.estimate && !p.onEstimate ? "left off" : fmtDate(new Date(p.createdAt))}
                  </span>
                  {!p.sent && (
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Delete this ${AREA_LABEL[p.area].toLowerCase()} photo`}
                      onClick={() => {
                        if (!confirm("Delete this photo? It hasn't been sent to the customer.")) return;
                        start(async () => {
                          const r = await deletePhoto(p.id);
                          setError(r.error ?? null);
                          router.refresh();
                        });
                      }}
                      className="absolute -top-2 -right-2 flex size-6 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-subtle shadow-sm hover:text-bad"
                    >
                      <X size={13} aria-hidden />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {error && (
        <div className="mt-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </Card>
  );
}
