import { eq } from "drizzle-orm";
import { CheckCircle2 } from "lucide-react";
import { getDb, schema } from "@/lib/db";
import { donePhotoUrl, jobPhotos, type JobPhoto } from "@/lib/jobs/done";
import { AREA_LABEL, PHOTO_AREAS } from "@/lib/photos/areas";
import { fmtDate } from "@/lib/format";
import { CustomerPageShell } from "@/components/customer-page-shell";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your before & after · Pinto's Pressure Washing", robots: { index: false, follow: false } };

/** The customer's before & after page, texted when their job is completed. */
export default async function DonePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const [job] = /^[A-Za-z0-9_-]{20,64}$/.test(token) ? await db.select().from(schema.jobs).where(eq(schema.jobs.doneToken, token)) : [];
  if (!job) {
    return (
      <CustomerPageShell>
        <div className="mx-auto max-w-[460px] rounded-3xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
          <h1 className="font-display text-[23px] font-extrabold text-ink">This page isn&apos;t available</h1>
          <p className="mt-1.5 text-[14px] font-semibold text-muted">Reply to our text and we&apos;ll send it again.</p>
        </div>
      </CustomerPageShell>
    );
  }
  const [[contact], photos] = await Promise.all([
    db.select({ firstName: schema.ghlContacts.firstName, name: schema.ghlContacts.name }).from(schema.ghlContacts).where(eq(schema.ghlContacts.id, job.contactId)),
    jobPhotos(job),
  ]);
  const first = contact ? contact.firstName || contact.name.split(" ")[0] : null;
  // One row per part of the property, before beside after.
  const rows = PHOTO_AREAS.map((area) => ({
    area,
    before: photos.before.filter((p) => p.area === area),
    after: photos.after.filter((p) => p.area === area),
  })).filter((r) => r.after.length || r.before.length);

  const pic = (p: JobPhoto, label: string) => (
    <a key={p.id} href={donePhotoUrl(token, p.id)} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-xl bg-field">
      {/* Plain img: served by our own route, already resized. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={donePhotoUrl(token, p.id, "thumb")} alt={`${label} photo`} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-[1.02]" />
    </a>
  );
  const column = (list: JobPhoto[], label: "Before" | "After", area: string) => (
    <div className="min-w-0">
      <div className={`mb-1.5 text-[11px] font-extrabold tracking-[1px] uppercase ${label === "After" ? "text-good" : "text-muted"}`}>{label}</div>
      {list.length ? (
        <div className="grid gap-2">{list.map((p) => pic(p, `${area} ${label.toLowerCase()}`))}</div>
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center rounded-xl border border-dashed border-line text-center text-[12px] font-semibold text-faint">
          No {label.toLowerCase()} photo
        </div>
      )}
    </div>
  );

  return (
    <CustomerPageShell>
      <div className="mx-auto flex max-w-[760px] flex-col gap-4">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2 text-[12px] font-extrabold tracking-[1px] text-good uppercase">
            <CheckCircle2 size={16} aria-hidden /> Job complete{job.completedAt ? ` · ${fmtDate(job.completedAt)}` : ""}
          </div>
          <h1 className="mt-1 font-display text-[26px] leading-tight font-extrabold text-ink">{first ? `All done, ${first}!` : "All done!"}</h1>
          <p className="mt-1 text-[14px] font-semibold text-muted">
            Here&apos;s your property before and after{job.services.length ? `: ${[...new Set(job.services.map((s) => s.name))].join(", ")}` : ""}. Tap any photo to see it full size.
          </p>
          {job.address && <p className="mt-2 text-[13px] font-bold text-ink-2">{job.address}</p>}
        </div>
        {rows.map((r) => (
          <section key={r.area} className="rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]" aria-label={AREA_LABEL[r.area]}>
            <h2 className="mb-3 text-[16px] font-extrabold text-ink">{AREA_LABEL[r.area]}</h2>
            <div className="grid grid-cols-2 gap-3">
              {column(r.before, "Before", AREA_LABEL[r.area])}
              {column(r.after, "After", AREA_LABEL[r.area])}
            </div>
          </section>
        ))}
      </div>
    </CustomerPageShell>
  );
}
