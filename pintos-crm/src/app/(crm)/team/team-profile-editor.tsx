"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Camera } from "lucide-react";
import { saveTeamProfile } from "@/lib/team/actions";
import { initials } from "@/lib/format";

/** Square-crop and shrink a picked photo to a 512 px JPEG in the browser, so uploads stay small. */
async function toJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const size = Math.min(512, side);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Name and photo customers see for one crew member (confirm page + texts). */
export function TeamProfileEditor({
  ghlUserId,
  ghlName,
  displayName,
  photoPath,
  canEdit,
}: {
  ghlUserId: string;
  ghlName: string;
  displayName: string | null;
  photoPath: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(displayName ?? "");
  const [photo, setPhoto] = useState<string | undefined>(undefined); // new data URL, "" = remove
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const shown = photo === "" ? null : (photo ?? photoPath);
  const dirty = photo !== undefined || name.trim() !== (displayName ?? "");

  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <div className="mb-2 text-[11.5px] font-extrabold tracking-[0.6px] text-muted uppercase">What customers see</div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => fileRef.current?.click()}
          aria-label={shown ? `Change ${ghlName}'s photo` : `Add a photo of ${ghlName}`}
          className="group relative size-16 shrink-0 cursor-pointer overflow-hidden rounded-full bg-gradient-to-b from-brand-hi to-brand text-[20px] font-extrabold text-white disabled:cursor-default"
        >
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="" className="size-full object-cover" />
          ) : (
            initials(name || ghlName)
          )}
          {canEdit && (
            <span className="absolute inset-x-0 bottom-0 flex h-6 items-center justify-center bg-navy/60 text-white">
              <Camera size={13} aria-hidden />
            </span>
          )}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setPhoto(await toJpeg(f));
              setMsg(null);
            } catch {
              setMsg({ error: "Couldn't read that image. Try a JPEG or PNG photo." });
            }
          }}
        />
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-[12px] font-extrabold text-ink-2">Name on texts</span>
          <input
            value={name}
            disabled={!canEdit}
            placeholder={ghlName}
            onChange={(e) => {
              setName(e.target.value);
              setMsg(null);
            }}
            className="w-full rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field"
          />
        </label>
      </div>
      {canEdit && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={pending || !dirty}
            onClick={() =>
              start(async () => {
                const r = await saveTeamProfile({ ghlUserId, displayName: name, photo });
                setMsg(r);
                if (r.ok) {
                  setPhoto(undefined);
                  router.refresh();
                }
              })
            }
            className="min-h-10 cursor-pointer rounded-[10px] bg-gradient-to-b from-brand-hi to-brand px-4 text-[13px] font-extrabold text-white shadow-[var(--shadow-brand)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save"}
          </button>
          {shown && (
            <button type="button" disabled={pending} onClick={() => setPhoto("")} className="min-h-10 cursor-pointer px-2 text-[12.5px] font-bold text-muted underline hover:text-ink">
              Remove photo
            </button>
          )}
          {msg?.ok && <span role="status" className="text-[12.5px] font-bold text-good">{msg.ok}</span>}
          {msg?.error && <span role="alert" className="text-[12.5px] font-bold text-bad">{msg.error}</span>}
        </div>
      )}
    </div>
  );
}
