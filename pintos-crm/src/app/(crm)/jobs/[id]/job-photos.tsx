"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Camera, Send, X } from "lucide-react";
import { AREA_LABEL, PHOTO_AREAS, photoUrl, type PhotoArea } from "@/lib/photos/areas";
import { deletePhoto } from "@/lib/photos/actions";
import { preparePhoto } from "@/lib/photos/client-image";
import { sendJobDonePhotos } from "@/lib/jobs/actions";
import { Button, Card, Notice } from "@/components/ui";

interface Pic {
  id: string;
  area: PhotoArea;
  /** Taken on this job by the crew (removable until the before & after is sent). */
  onJob?: boolean;
}

/**
 * Before & after on the job: the estimate's photos (before) and the ones the crew
 * takes when the work is done (after), side by side for each part of the property.
 * When the job is completed the customer is texted a link to see them.
 */
export function JobPhotos({
  jobId,
  contactId,
  status,
  before: initialBefore,
  after: initialAfter,
  sentAt,
  textOn,
  stage = "after",
  areas = [],
}: {
  jobId: string;
  contactId: string;
  status: string;
  before: Pic[];
  after: Pic[];
  /** "before": arrival photos of each area (walkthrough step 1). "after": the before | after grid. */
  stage?: "before" | "after";
  /** Areas of the property this job covers (from its services), so each gets a row even with no photo yet. */
  areas?: PhotoArea[];
  /** When the before & after text went out (then the photos are locked). */
  sentAt: string | null;
  /** Settings → Automatic texts: before & after text is on. */
  textOn: boolean;
}) {
  const router = useRouter();
  const [after, setAfter] = useState(initialAfter);
  const [before, setBefore] = useState(initialBefore);
  // Start on the first area still missing a photo for this stage.
  const [area, setArea] = useState<PhotoArea>(() =>
    stage === "before"
      ? (areas.find((a) => !initialBefore.some((b) => b.area === a)) ?? areas[0] ?? initialBefore[0]?.area ?? "driveway")
      : (initialBefore.find((b) => !initialAfter.some((a) => a.area === b.area))?.area ?? initialBefore[0]?.area ?? "driveway"),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const locked = !!sentAt || status === "cancelled";
  const beforeAreas = [...new Set(before.map((b) => b.area))];
  const rows = PHOTO_AREAS.filter(
    (a) => before.some((b) => b.area === a) || after.some((x) => x.area === a) || (stage === "before" && areas.includes(a)),
  );

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    let n = 0;
    for (const f of Array.from(files)) {
      n++;
      setBusy(files.length > 1 ? `Uploading ${n} of ${files.length}…` : "Uploading…");
      try {
        const { full, thumb } = await preparePhoto(f);
        const fd = new FormData();
        fd.set("contactId", contactId);
        fd.set("jobId", jobId);
        fd.set("area", area);
        fd.set("stage", stage);
        fd.set("width", String(full.w));
        fd.set("height", String(full.h));
        fd.set("full", full.blob, "photo.jpg");
        fd.set("thumb", thumb.blob, "thumb.jpg");
        const res = await fetch("/api/photos", { method: "POST", body: fd });
        const body = await res.json().catch(() => ({ error: "Upload failed." }));
        if (!res.ok) throw new Error(body.error ?? "Upload failed.");
        if (stage === "before") setBefore((xs) => [...xs, { id: body.id, area, onJob: true }]);
        else setAfter((xs) => [...xs, { id: body.id, area }]);
      } catch (e) {
        setError(e instanceof Error && e.message !== "encode" ? e.message : "Couldn't read that photo. Try again.");
      }
    }
    setBusy(null);
    if (file.current) file.current.value = "";
    router.refresh(); // so End job knows there are after photos now
    // Next area still missing a photo for this stage.
    const missing =
      stage === "before" ? areas.find((a) => a !== area && !before.some((x) => x.area === a)) : beforeAreas.find((a) => a !== area && !after.some((x) => x.area === a));
    if (missing) setArea(missing);
  };

  const remove = async (p: Pic) => {
    const r = await deletePhoto(p.id);
    if (r.ok) {
      setAfter((xs) => xs.filter((x) => x.id !== p.id));
      setBefore((xs) => xs.filter((x) => x.id !== p.id));
      router.refresh();
    }
    else setError(r.error ?? "Couldn't remove it.");
  };

  const thumb = (p: Pic, label: string, removable: boolean) => (
    <div key={p.id} className="relative">
      <a href={photoUrl(p.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-field">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photoUrl(p.id, "thumb")} alt={label} loading="lazy" className="aspect-[4/3] w-full object-cover" />
      </a>
      {removable && (
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={() => remove(p)}
          className="absolute top-1 right-1 flex size-8 cursor-pointer items-center justify-center rounded-full bg-navy/75 text-white hover:bg-bad pointer-fine:size-6"
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );

  const uploader = (
    <>
      {!locked && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="block min-w-[150px] flex-1">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Area</span>
            <select
              value={area}
              onChange={(e) => setArea(e.target.value as PhotoArea)}
              className="min-h-11 w-full cursor-pointer rounded-lg border border-line-field bg-surface px-2.5 text-[13px] font-semibold text-ink"
            >
              {PHOTO_AREAS.map((a) => (
                <option key={a} value={a}>
                  {AREA_LABEL[a]}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" disabled={!!busy} onClick={() => file.current?.click()} className="min-h-11">
            <Camera size={16} aria-hidden /> {busy ?? (stage === "before" ? "Add before photo" : "Add after photo")}
          </Button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            hidden
            onChange={(e) => upload(e.target.files)}
          />
        </div>
      )}
      {error && (
        <div className="mt-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </>
  );

  /* ---------- Before: photos of each area on arrival ---------- */
  if (stage === "before") {
    return (
      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-[15px] font-extrabold">Before photos</div>
          <span className="text-[12px] font-bold text-muted">
            {before.filter((p) => p.onJob).length} taken today
          </span>
        </div>
        <p className="mt-0.5 text-[12px] font-semibold text-muted">
          Take a photo of each area before you start, from the same spot you&apos;ll take the after photo. They go next to the after photos the customer gets.
        </p>
        <div className="mt-3 space-y-3">
          {rows.map((a) => {
            const b = before.filter((x) => x.area === a);
            return (
              <div key={a}>
                <div className="mb-1 text-[12.5px] font-extrabold text-ink-2">{AREA_LABEL[a]}</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {b.map((p) => thumb(p, `${AREA_LABEL[a]} before${p.onJob ? "" : " (from the estimate)"}`, !locked && !!p.onJob))}
                  {!locked && (
                    <button
                      type="button"
                      onClick={() => {
                        setArea(a);
                        file.current?.click();
                      }}
                      className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#9CC3DE] bg-[#F4F9FD] text-[12px] font-extrabold text-blue hover:bg-[#EAF4FB]"
                    >
                      <Camera size={18} aria-hidden /> {b.length ? "Another" : "Take before photo"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {uploader}
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[15px] font-extrabold">Before &amp; after</div>
        <span className="text-[12px] font-bold text-muted">
          {sentAt ? `Sent to the customer ${sentAt}` : `${after.length} after photo${after.length === 1 ? "" : "s"}`}
        </span>
      </div>
      <p className="mt-0.5 text-[12px] font-semibold text-muted">
        {sentAt
          ? "The customer has the link to these photos."
          : textOn
            ? "Take an after photo of each area when it's done. When you tap End job, the customer gets a text with these before & after photos."
            : "Take an after photo of each area when it's done. (The before & after text is off in Settings → Automatic texts.)"}
      </p>

      {rows.length > 0 && (
        <div className="mt-3 space-y-3">
          {rows.map((a) => {
            const b = before.filter((x) => x.area === a);
            const af = after.filter((x) => x.area === a);
            return (
              <div key={a}>
                <div className="mb-1 text-[12.5px] font-extrabold text-ink-2">{AREA_LABEL[a]}</div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <div className="mb-1 text-[10.5px] font-extrabold tracking-[0.8px] text-muted uppercase">Before</div>
                    {b.length ? (
                      <div className="grid gap-1.5">{b.map((p) => thumb(p, `${AREA_LABEL[a]} before`, false))}</div>
                    ) : (
                      <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-line text-[11.5px] font-semibold text-faint">None</div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="mb-1 text-[10.5px] font-extrabold tracking-[0.8px] text-good uppercase">After</div>
                    {af.length ? (
                      <div className="grid gap-1.5">{af.map((p) => thumb(p, `${AREA_LABEL[a]} after`, !locked))}</div>
                    ) : locked ? (
                      <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-line text-[11.5px] font-semibold text-faint">None</div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setArea(a);
                          file.current?.click();
                        }}
                        className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-[#9CC3DE] bg-[#F4F9FD] text-[12px] font-extrabold text-blue hover:bg-[#EAF4FB]"
                      >
                        <Camera size={18} aria-hidden /> Take after photo
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {before.length === 0 && after.length === 0 && (
        <p className="mt-3 rounded-lg bg-field px-3 py-2 text-[12px] font-semibold text-muted">No before photos on this job&apos;s estimate. You can still add after photos.</p>
      )}

      {uploader}
      {status === "completed" && !sentAt && after.length > 0 && textOn && (
        <div className="mt-3 border-t border-line-soft pt-3">
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await sendJobDonePhotos(jobId);
                setMsg(r);
                if (r.ok) router.refresh();
              })
            }
          >
            <Send size={15} aria-hidden /> {pending ? "Sending…" : "Text the before & after now"}
          </Button>
        </div>
      )}
      {msg?.ok && (
        <div className="mt-2">
          <Notice tone="ok">{msg.ok}</Notice>
        </div>
      )}
      {msg?.error && (
        <div className="mt-2">
          <Notice tone="error">{msg.error}</Notice>
        </div>
      )}
    </Card>
  );
}
