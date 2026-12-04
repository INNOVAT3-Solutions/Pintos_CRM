"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronDown, Plus, X } from "lucide-react";
import { AREA_LABEL, areaForService, PHOTO_AREAS, photoUrl, type PhotoArea, type PhotoInfo } from "@/lib/photos/areas";
import { deletePhoto, listPhotos, setPhotoArea } from "@/lib/photos/actions";
import { fmtDate } from "@/lib/format";
import { Card, Notice } from "@/components/ui";
import { openImage, toJpeg } from "@/lib/photos/client-image";

/**
 * Photos of each area Nick will clean. Taken on the phone (or picked from the
 * library), shrunk before upload, and shown to the customer on the estimate and
 * the PDF. Earlier visits' photos of the house can be added again.
 */
export function EstimatePhotos({
  contactId,
  estimateId,
  locked,
  photoIds,
  onChange,
  serviceNames = [],
}: {
  contactId: string | null;
  estimateId: string | null;
  locked: boolean;
  photoIds: string[];
  onChange: (ids: string[]) => void;
  /** Services on the estimate, so their areas are offered first. */
  serviceNames?: string[];
}) {
  const [all, setAll] = useState<PhotoInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<Partial<Record<PhotoArea, HTMLInputElement | null>>>({});
  // Latest ids, so uploads that finish one after another all land in the estimate.
  const ids = useRef(photoIds);
  ids.current = photoIds;

  useEffect(() => {
    if (!contactId) {
      setAll([]);
      return;
    }
    let live = true;
    listPhotos(contactId).then((p) => live && setAll(p));
    return () => {
      live = false;
    };
  }, [contactId]);

  const byId = new Map(all.map((p) => [p.id, p]));
  const shown = photoIds.map((id) => byId.get(id)).filter((p): p is PhotoInfo => !!p);
  const earlier = all.filter((p) => !photoIds.includes(p.id));

  const upload = async (area: PhotoArea, files: FileList | null) => {
    if (!files?.length || !contactId) return;
    setError(null);
    const list = [...files].slice(0, 20);
    let done = 0;
    for (const file of list) {
      setBusy(list.length > 1 ? `Adding photo ${done + 1} of ${list.length}…` : "Adding photo…");
      try {
        const img = await openImage(file);
        const full = await toJpeg(img, 1280, 0.8);
        const thumb = await toJpeg(img, 480, 0.72);
        if ("close" in img) img.close();
        const fd = new FormData();
        fd.set("contactId", contactId);
        fd.set("area", area);
        if (estimateId) fd.set("estimateId", estimateId);
        fd.set("width", String(full.w));
        fd.set("height", String(full.h));
        fd.set("full", full.blob, "photo.jpg");
        fd.set("thumb", thumb.blob, "thumb.jpg");
        const res = await fetch("/api/photos", { method: "POST", body: fd });
        const body = await res.json().catch(() => ({ error: "Upload failed." }));
        if (!res.ok) throw new Error(body.error ?? "Upload failed.");
        const info = body as PhotoInfo;
        setAll((a) => [info, ...a]);
        ids.current = [...ids.current, info.id];
        onChange(ids.current);
        done++;
      } catch (e) {
        setError(e instanceof Error && e.message !== "encode" ? e.message : "Couldn't read that photo. Try again or pick a JPEG/PNG.");
      }
    }
    setBusy(null);
  };

  const remove = async (p: PhotoInfo) => {
    onChange(photoIds.filter((id) => id !== p.id));
    // A photo just taken for this estimate and never sent is deleted; anything else stays in the house's file.
    if (!p.sent && (p.estimateId === null || p.estimateId === estimateId)) {
      const r = await deletePhoto(p.id);
      if (r.ok) setAll((a) => a.filter((x) => x.id !== p.id));
    }
  };

  const move = async (p: PhotoInfo, area: PhotoArea) => {
    setAll((a) => a.map((x) => (x.id === p.id ? { ...x, area } : x)));
    const r = await setPhotoArea(p.id, area);
    if (r.error) {
      setAll((a) => a.map((x) => (x.id === p.id ? { ...x, area: p.area } : x)));
      setError(r.error);
    }
  };

  // Areas for the services on this estimate come first (and stand out); the rest follow.
  const suggested = new Set(serviceNames.map(areaForService).filter((a): a is PhotoArea => !!a));
  const areas = [...PHOTO_AREAS.filter((a) => suggested.has(a)), ...PHOTO_AREAS.filter((a) => !suggested.has(a))];
  const count = (a: PhotoArea) => shown.filter((p) => p.area === a).length;
  const ordered = [...shown].sort((a, b) => PHOTO_AREAS.indexOf(a.area) - PHOTO_AREAS.indexOf(b.area));

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[15px] font-extrabold">
          <Camera size={16} className="text-brand" aria-hidden /> Photos of the work areas
        </div>
        {shown.length > 0 && <span className="text-[12px] font-bold text-muted">{shown.length} on this estimate</span>}
      </div>
      {!contactId ? (
        <p className="mt-1 text-[12.5px] font-semibold text-muted">Pick the customer first, then add photos.</p>
      ) : (
        <>
          {!locked && (
            <>
              <p className="mt-1 mb-2 text-[12px] font-semibold text-muted">Tap the part of the property, then take or pick the photo. The customer sees each one next to that service.</p>
              <div className="flex flex-wrap gap-1.5" data-testid="photo-areas">
                {areas.map((area) => {
                  const n = count(area);
                  const hot = suggested.has(area);
                  return (
                    <label
                      key={area}
                      className={`relative inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3 text-[12.5px] font-extrabold pointer-fine:min-h-8 ${
                        hot ? "border-brand bg-brand-tint text-brand-deep" : "border-line-field text-ink-2 hover:border-brand hover:text-brand-deep"
                      } ${busy ? "pointer-events-none opacity-50" : ""} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sky`}
                    >
                      <Plus size={14} aria-hidden />
                      {AREA_LABEL[area]}
                      {n > 0 && <span className="ml-0.5 rounded-full bg-white/80 px-1.5 text-[11px] text-ink">{n}</span>}
                      <input
                        ref={(el) => {
                          inputs.current[area] = el;
                        }}
                        type="file"
                        accept="image/*"
                        multiple
                        aria-label={`Add ${AREA_LABEL[area].toLowerCase()} photos`}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files;
                          upload(area, f).finally(() => {
                            if (inputs.current[area]) inputs.current[area]!.value = "";
                          });
                        }}
                      />
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {ordered.length > 0 ? (
            <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 xl:grid-cols-6" data-testid="photo-grid">
              {ordered.map((p) => {
                const canMove = !locked && !p.sent;
                return (
                  <li key={p.id} className="relative">
                    <a href={photoUrl(p.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line-soft bg-field">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photoUrl(p.id, "thumb")} alt={`${AREA_LABEL[p.area]} photo`} className="aspect-square w-full object-cover" loading="lazy" />
                    </a>
                    {/* The area, on the photo. Tap it to move the photo to another part of the property. */}
                    <span className="pointer-events-none absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 rounded-lg bg-navy/75 px-2 py-1 text-[11.5px] font-extrabold text-white">
                      <span className="truncate">{AREA_LABEL[p.area]}</span>
                      {canMove && <ChevronDown size={13} className="shrink-0" aria-hidden />}
                    </span>
                    {canMove && (
                      <select
                        aria-label={`Part of the property for this ${AREA_LABEL[p.area].toLowerCase()} photo`}
                        value={p.area}
                        onChange={(e) => move(p, e.target.value as PhotoArea)}
                        className="absolute inset-x-1 bottom-1 h-8 cursor-pointer opacity-0"
                      >
                        {PHOTO_AREAS.map((a) => (
                          <option key={a} value={a}>
                            {AREA_LABEL[a]}
                          </option>
                        ))}
                      </select>
                    )}
                    {!locked && (
                      <button
                        type="button"
                        aria-label={`Remove this ${AREA_LABEL[p.area].toLowerCase()} photo`}
                        onClick={() => remove(p)}
                        className="absolute top-1 right-1 flex size-8 cursor-pointer items-center justify-center rounded-full bg-navy/70 text-white hover:bg-bad pointer-fine:size-6"
                      >
                        <X size={14} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            locked && <p className="mt-2 text-[12.5px] font-semibold text-faint">No photos on this estimate.</p>
          )}
        </>
      )}

      {busy && <p className="mt-2 text-[12.5px] font-bold text-blue" role="status">{busy}</p>}
      {error && (
        <div className="mt-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {!locked && earlier.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] font-extrabold text-blue hover:text-brand">
            Photos from earlier visits ({earlier.length}) — add them to this estimate
          </summary>
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-8">
            {earlier.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange([...photoIds, p.id])}
                className="group cursor-pointer text-left"
                aria-label={`Add ${AREA_LABEL[p.area].toLowerCase()} photo from ${fmtDate(new Date(p.createdAt))}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl(p.id, "thumb")} alt="" loading="lazy" className="aspect-square w-full rounded-lg border border-line-soft object-cover group-hover:border-brand" />
                <span className="mt-0.5 block truncate text-[11px] font-extrabold text-ink">+ {AREA_LABEL[p.area]}</span>
                <span className="block truncate text-[10.5px] font-semibold text-muted">
                  {fmtDate(new Date(p.createdAt))}
                  {p.estimateNumber ? ` · #${p.estimateNumber}` : ""}
                </span>
              </button>
            ))}
          </div>
        </details>
      )}
    </Card>
  );
}
